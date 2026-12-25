import fs from "node:fs";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { DATA_DIR } from "./storage.mjs";
import { createNovelState } from "./novel-state.mjs";
import { createHostBridge, findPages } from "./host-bridge.mjs";

const self = fileURLToPath(import.meta.url);
const statusFile = path.join(DATA_DIR, "session.json");
const lockFile = path.join(DATA_DIR, "owner");
const stopFile = path.join(DATA_DIR, "stop");
const missing = "当前 Codex 没有可用的本机调试连接。未启动写作条，也未重启 Codex。";
function alive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}
function read(file) {
  try { return fs.readFileSync(file, "utf8"); }
  catch (error) { if (error.code !== "ENOENT") throw error; return ""; }
}
function status() {
  const owner = Number(read(lockFile));
  if (!alive(owner)) return null;
  const current = JSON.parse(read(statusFile) || "{}");
  return current.pid === owner ? current.status : "正在连接";
}

// Verify the listener belongs to this user's packaged Codex, not a web browser.
function desktop() {
  const system = path.join(process.env.SystemRoot, "System32");
  const ps = String.raw`$sid=(Get-Process -Id $PID).SessionId
Get-CimInstance Win32_Process -Filter "Name='ChatGPT.exe' OR Name='Codex.exe'" |
Where-Object { $_.SessionId -eq $sid -and $_.ExecutablePath -match '\\WindowsApps\\OpenAI\.Codex_[^\\]+\\app\\(ChatGPT|Codex)\.exe$' -and $_.CommandLine -notmatch '--type=' -and $_.CommandLine -match '--remote-debugging-port=(\d+)' } |
ForEach-Object { "$($_.ProcessId) $([regex]::Match($_.CommandLine,'--remote-debugging-port=(\d+)').Groups[1].Value)" }`;
  const opts = { windowsHide: true, encoding: "utf8", timeout: 8000 };
  const apps = execFileSync(path.join(system, "WindowsPowerShell/v1.0/powershell.exe"),
    ["-NoProfile", "-NonInteractive", "-Command", ps], opts);
  const sockets = execFileSync(path.join(system, "netstat.exe"), ["-ano", "-p", "tcp"], opts);
  for (const match of apps.matchAll(/^(\d+) (\d+)\s*$/gm)) {
    for (const row of sockets.trim().split(/\r?\n/)) {
      const [, local, remote, , pid] = row.trim().split(/\s+/);
      if (pid !== match[1] || remote !== "0.0.0.0:0" || !local.startsWith("127.0.0.1:")) continue;
      const port = Number(local.split(":")[1]);
      if (port === Number(match[2])) return { pid: Number(pid), port };
    }
  }
}

async function worker() {
  const app = desktop();
  if (!app || !(await findPages(app.port)).length) return;
  const novel = createNovelState();
  novel.strip();
  const bridge = createHostBridge(app.port, novel.strip, novel.write);
  const prior = read(lockFile);
  if (prior && alive(Number(prior))) return;
  if (prior) fs.rmSync(lockFile, { force: true });
  fs.writeFileSync(lockFile, String(process.pid), { flag: "wx" });
  let last;
  try {
    await bridge.setEnabled(true);
    while (alive(app.pid) && fs.existsSync(self) && read(stopFile) !== String(process.pid)) {
      const message = bridge.status();
      if (last !== message) {
        fs.writeFileSync(statusFile + ".tmp", JSON.stringify({pid:process.pid, status:message}));
        fs.renameSync(statusFile + ".tmp", statusFile);
        last = message;
      }
      await sleep(350);
    }
  } finally {
    await bridge.setEnabled(false);
    if (read(lockFile) === String(process.pid)) {
      fs.rmSync(statusFile, { force: true });
      fs.rmSync(stopFile, { force: true });
      fs.rmSync(lockFile, { force: true });
    }
  }
}
async function main(action) {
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
  if (current) return current;
  const app = desktop();
  if (!app || !(await findPages(app.port)).length) return missing;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const flags = +process.versions.node.split(".")[0] < 22 ? ["--experimental-websocket"] : [];
  const child = spawn(process.execPath, [...flags, self, "worker"], {
    detached: true, stdio: "ignore", windowsHide: true, cwd: path.dirname(self)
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

try {
  const result = await main(process.argv[2]);
  if (result) console.log(result);
} catch (error) {
  console.error("写作条操作失败", error.code || error.name);
  process.exitCode = 1;
}
