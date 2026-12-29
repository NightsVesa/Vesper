import fs from "node:fs";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { DATA_DIR, writeFileAtomic } from "./storage.mjs";
import { createNovelState } from "./novel-state.mjs";
import { createHostBridge, findPages } from "./host-bridge.mjs";

const self = fileURLToPath(import.meta.url);
const statusFile = path.join(DATA_DIR, "session.json");
const lockFile = path.join(DATA_DIR, "owner");
const stopFile = path.join(DATA_DIR, "stop");
const missing = "当前 Codex 没有可用的本机调试连接。可先让 Vesper 配置 Codex 快捷方式，完全退出后从桌面的 Codex 重新启动。";
const powershell = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const DEFAULT_PORT = 19229;
const HEARTBEAT_TTL_MS = 15000;
const HEARTBEAT_INTERVAL_MS = 4000;

function resolveCodexAlias() {
  const winApps = path.join(process.env.LOCALAPPDATA || "", "Microsoft", "WindowsApps");
  const dirs = [
    path.join(winApps, "OpenAI.Codex_2p2nqsd0c76g0"),
    winApps,
  ];
  for (const dir of dirs) {
    try {
      // WindowsApps AppExecutionAlias is an IO_REPARSE_TAG_APPEXECLINK reparse point:
      // fs.existsSync returns false on it, whereas readdirSync reliably sees the entry.
      if (fs.readdirSync(dir).some(name => name.toLowerCase() === "chatgpt-desktop.exe")) {
        return path.join(dir, "chatgpt-desktop.exe");
      }
    } catch { /* Directory absent or inaccessible. */ }
  }
  return "";
}

function shortcuts(action) {
  const script = path.join(path.dirname(self), "shortcuts.ps1");
  const result = execFileSync(powershell,
    ["-NoProfile", "-NonInteractive", "-File", script, "-Action", action],
    { windowsHide: true, encoding: "utf8", timeout: 15000 }).trim();
  switch (result) {
    case "ready": return "桌面和开始菜单中的 Codex 快捷方式已更新（双击即自动启动并挂载写作条，支持右键固定到任务栏）。完全退出后从桌面或任务栏 Codex 图标启动即可。";
    case "ready-vbs": return "桌面和开始菜单中的 Codex 快捷方式已更新（双击即自动启动并挂载写作条，与 Antigravity 一致）。完全退出后从桌面 Codex 图标启动即可。";
    case "restored": return "已移除 Vesper 管理的快捷方式和本机启动器。完全退出后从原来的 Codex 图标启动即可。";
    case "conflict": return "已有同名 Codex 快捷方式，为保留原入口，未做更改。";
    case "no-alias": return "未找到商店版 Codex 的 chatgpt-desktop.exe 启动别名，未创建快捷方式。";
    default: throw Error("shortcut");
  }
}

function alive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}

function read(file) {
  try { return fs.readFileSync(file, "utf8"); }
  catch (error) { if (error?.code !== "ENOENT") throw error; return ""; }
}

function readSession() {
  try {
    const raw = read(statusFile);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function isLockFresh(owner) {
  if (!alive(owner)) return false;
  const current = readSession();
  if (current && current.pid === owner && typeof current.updatedAt === "number") {
    return Date.now() - current.updatedAt < HEARTBEAT_TTL_MS;
  }
  try {
    // Allow a brief startup window before session.json is first written.
    const stat = fs.statSync(lockFile);
    return Date.now() - stat.mtimeMs < HEARTBEAT_TTL_MS;
  } catch {
    return false;
  }
}

function status() {
  let owner;
  try {
    owner = Number(read(lockFile));
  } catch {
    return null;
  }
  if (!isLockFresh(owner)) return null;
  const current = readSession();
  return current?.pid === owner && typeof current.status === "string" ? current.status : "正在连接";
}

// Verify the listener belongs to this user's packaged Codex, not a web browser.
function desktop() {
  const ps = String.raw`$sid = (Get-Process -Id $PID).SessionId
$procs = Get-CimInstance Win32_Process -Filter "Name='ChatGPT.exe' OR Name='Codex.exe'" |
  Where-Object { $_.SessionId -eq $sid -and $_.ExecutablePath -match '\\WindowsApps\\OpenAI\.Codex_[^\\]+\\app\\(ChatGPT|Codex)\.exe$' -and $_.CommandLine -notmatch '--type=' -and $_.CommandLine -match '--remote-debugging-port=(\d+)' }
if (-not $procs) { exit 0 }
$listeners = @{}
try {
  Get-NetTCPConnection -LocalAddress 127.0.0.1 -State Listen -ErrorAction Stop |
    ForEach-Object { $listeners["$($_.OwningProcess):$($_.LocalPort)"] = $true }
} catch {
  (& "$env:SystemRoot\System32\netstat.exe" -ano -p tcp) | ForEach-Object {
    $cols = ($_ -replace '^\s+','') -split '\s+'
    if ($cols.Length -ge 5 -and $cols[1] -like '127.0.0.1:*' -and $cols[2] -eq '0.0.0.0:0') {
      $listeners["$($cols[4]):$($cols[1].Split(':')[1])"] = $true
    }
  }
}
foreach ($p in $procs) {
  $port = [regex]::Match($p.CommandLine, '--remote-debugging-port=(\d+)').Groups[1].Value
  if ($listeners.ContainsKey("$($p.ProcessId):$port")) {
    "$($p.ProcessId) $port"
  }
}`;
  const out = execFileSync(powershell,
    ["-NoProfile", "-NonInteractive", "-Command", ps],
    { windowsHide: true, encoding: "utf8", timeout: 8000 });
  const match = /^(\d+) (\d+)\s*$/m.exec(out);
  if (match) return { pid: Number(match[1]), port: Number(match[2]) };
}

async function worker() {
  const app = desktop();
  if (!app || !(await findPages(app.port)).length) return;
  const novel = createNovelState();
  novel.strip();
  const bridge = createHostBridge(app.port, novel.strip, novel.write, novel.history);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const prior = read(lockFile);
  if (prior && isLockFresh(Number(prior))) return;
  if (prior) fs.rmSync(lockFile, { force: true });
  fs.writeFileSync(lockFile, String(process.pid), { flag: "wx" });

  let stopping = false;
  const requestStop = () => { stopping = true; };
  process.once("SIGTERM", requestStop);
  process.once("SIGINT", requestStop);

  let last;
  let lastBeat = 0;
  try {
    await bridge.setEnabled(true);
    while (!stopping && alive(app.pid) && fs.existsSync(self) && read(stopFile) !== String(process.pid)) {
      const message = bridge.status();
      const now = Date.now();
      if (last !== message || now - lastBeat >= HEARTBEAT_INTERVAL_MS) {
        writeFileAtomic(statusFile, JSON.stringify({ pid: process.pid, status: message, updatedAt: now }), { flush: false });
        last = message;
        lastBeat = now;
      }
      await sleep(350);
    }
  } finally {
    process.removeListener("SIGTERM", requestStop);
    process.removeListener("SIGINT", requestStop);
    await bridge.setEnabled(false);
    if (read(lockFile) === String(process.pid)) {
      fs.rmSync(statusFile, { force: true });
      fs.rmSync(stopFile, { force: true });
      fs.rmSync(lockFile, { force: true });
    }
  }
}

async function startWorker() {
  const existing = status();
  if (existing) return existing;
  const app = desktop();
  if (!app || !(await findPages(app.port)).length) return missing;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const flags = +process.versions.node.split(".")[0] < 22 ? ["--experimental-websocket"] : [];
  const child = spawn(process.execPath, [...flags, self, "worker"], {
    detached: true, stdio: "ignore", windowsHide: true, cwd: path.dirname(self),
  });
  child.unref();
  for (let i = 0; i < 100; i++) {
    await sleep(120);
    const message = status();
    if (message && message !== "正在连接") return message;
    if (child.exitCode !== null) break;
  }
  return status() || "写作后台未启动，请检查本机调试连接及 TXT 文件路径。";
}

async function attach() {
  for (let i = 0; i < 35; i++) {
    try {
      // Cheap local HTTP probe avoids spawning PowerShell repeatedly while Codex is still booting.
      let probeReady = false;
      try {
        probeReady = (await findPages(DEFAULT_PORT)).length > 0;
      } catch { /* Port not open yet or Codex uses a custom port. */ }
      if (probeReady || i % 5 === 4) {
        const app = desktop();
        if (app && (await findPages(app.port)).length) {
          return await startWorker();
        }
      }
    } catch { /* Wait for Electron CDP target to initialize. */ }
    await sleep(800);
  }
  return missing;
}

async function launch() {
  const alias = resolveCodexAlias();
  if (!alias) return "未找到商店版 Codex 的 chatgpt-desktop.exe 启动别名。";
  const child = spawn("cmd.exe", [
    "/d", "/s", "/c", "start", "", alias,
    "--remote-debugging-address=127.0.0.1",
    "--remote-debugging-port=" + DEFAULT_PORT,
  ], { detached: true, stdio: "ignore", windowsHide: true });
  child.unref();
  return attach();
}

async function main(action) {
  if (action === "setup" || action === "restore") return shortcuts(action);
  if (action === "launch") return launch();
  if (action === "attach") return attach();
  if (action === "worker") return worker();
  const current = status();
  if (action === "status") return current || "插件写作条已关闭";
  if (action === "close") {
    if (!current) return "插件写作条已关闭";
    fs.writeFileSync(stopFile, read(lockFile));
    for (let i = 0; i < 50 && status(); i++) await sleep(100);
    return status() ? "正在关闭，请稍后查询状态" : "插件写作条已关闭";
  }
  if (action !== "open") throw Error("action");
  return startWorker();
}

try {
  const result = await main(process.argv[2]);
  if (result) console.log(result);
} catch (error) {
  console.error("写作条操作失败", error?.code || error?.name);
  process.exitCode = 1;
}
