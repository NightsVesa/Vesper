import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const DATA_DIR = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), ".local", "share"),
  "AntigravityStealthNovel"
);
const CONFIG_PATH = path.join(DATA_DIR, "config.json");
const DRAFT_PATH = path.join(DATA_DIR, "draft.tmp");

const CODEX_HELPER_EXE = path.join(
  os.homedir(),
  ".gemini",
  "antigravity",
  "scratch",
  "codex-stealth-novel",
  "dist",
  "CodexLogHelper.exe"
);
const CODEX_HELPER_CONFIG = path.join(
  process.env.LOCALAPPDATA || os.homedir(),
  "CodexStealthNovel",
  "config.json"
);

export function defaultTxtPath() {
  const docs = path.join(os.homedir(), "Documents");
  if (fs.existsSync(docs)) return path.join(docs, "codex-novel.txt");
  return path.join(os.homedir(), "codex-novel.txt");
}

export function countNonWhitespace(text) {
  let count = 0;
  for (const ch of text) if (!/[\s\x00-\x1f]/u.test(ch)) count++;
  return count;
}

export function normalizeConfig(raw = {}) {
  const txtPath =
    typeof raw.txtPath === "string" && raw.txtPath.trim()
      ? resolveUserPath(raw.txtPath.trim())
      : defaultTxtPath();
  const logPrefix =
    typeof raw.logPrefix === "string" && raw.logPrefix.trim()
      ? raw.logPrefix.trim().slice(0, 32)
      : "[ag:idle]";
  const stripHeight = Number(raw.stripHeight);
  return {
    txtPath,
    logPrefix,
    autoIndent: raw.autoIndent === true,
    showGuide: raw.showGuide !== false,
    composerEnabled: raw.composerEnabled !== false,
    stripHeight: Number.isFinite(stripHeight)
      ? Math.min(52, Math.max(28, Math.round(stripHeight)))
      : 40,
    codexOverlayEnabled: raw.codexOverlayEnabled === true,
  };
}

function resolveUserPath(inputPath) {
  if (inputPath.startsWith("~/") || inputPath.startsWith("~\\")) {
    return path.join(os.homedir(), inputPath.slice(2));
  }
  return path.resolve(inputPath);
}

export function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
      return normalizeConfig(parsed);
    }
  } catch {
    // Fall through to defaults
  }
  const cfg = normalizeConfig({});
  saveConfig(cfg);
  return cfg;
}

export function saveConfig(cfg) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), "utf8");
  syncCodexHelperConfig(cfg);
}

function syncCodexHelperConfig(cfg) {
  try {
    if (!fs.existsSync(CODEX_HELPER_CONFIG)) return;
    const raw = JSON.parse(fs.readFileSync(CODEX_HELPER_CONFIG, "utf8"));
    raw.OutputTxtPath = cfg.txtPath;
    raw.AutoIndentParagraph = cfg.autoIndent;
    raw.ShowGuideBorder = cfg.showGuide;
    fs.writeFileSync(CODEX_HELPER_CONFIG, JSON.stringify(raw, null, 2), "utf8");
  } catch {
    // Optional sync only
  }
}

export function ensureTxtFile(filePath) {
  const dir = path.dirname(filePath);
  if (dir && !fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, "", "utf8");
  }
}

export function readTxtStats(filePath) {
  ensureTxtFile(filePath);
  const content = fs.readFileSync(filePath, "utf8");
  const totalChars = countNonWhitespace(content);
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  let lastTail = "";
  if (lines.length > 0) {
    const last = Array.from(lines.at(-1));
    lastTail = (last.length > 18 ? "…" : "") + last.slice(-18).join("");
  }
  return {
    filePath,
    fileName: path.basename(filePath),
    totalChars,
    paragraphCount: lines.length,
    lastTail,
    recentLines: lines.slice(-5),
  };
}

function needsLeadingNewline(filePath) {
  const stat = fs.statSync(filePath);
  if (stat.size <= 0) return false;
  const fd = fs.openSync(filePath, "r");
  try {
    const buf = Buffer.alloc(1);
    fs.readSync(fd, buf, 0, 1, stat.size - 1);
    return buf[0] !== 0x0a;
  } finally {
    fs.closeSync(fd);
  }
}

export function appendParagraph(cfg, rawText) {
  const trimmed = typeof rawText === "string" ? rawText.trim() : "";
  if (!trimmed) {
    return { ok: false, stats: readTxtStats(cfg.txtPath) };
  }
  ensureTxtFile(cfg.txtPath);
  const line = cfg.autoIndent ? `　　${trimmed}` : trimmed;
  const leading = needsLeadingNewline(cfg.txtPath) ? os.EOL : "";
  fs.appendFileSync(cfg.txtPath, `${leading}${line}${os.EOL}`, "utf8");
  // The caller must distinguish a committed line from a subsequent metadata error.
  return { ok: true };
}

export function loadDraft() {
  try {
    return fs.readFileSync(DRAFT_PATH, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return "";
    throw error;
  }
}

export function saveDraft(text) {
  if (!text) {
    fs.rmSync(DRAFT_PATH, { force: true });
    return;
  }
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DRAFT_PATH + ".new", text, "utf8");
  fs.renameSync(DRAFT_PATH + ".new", DRAFT_PATH);
}

export function openTxtInEditor(filePath) {
  ensureTxtFile(filePath);
  if (process.platform === "win32") {
    const child = spawn("cmd.exe", ["/c", "start", "", filePath], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    child.unref();
  } else if (process.platform === "darwin") {
    const child = spawn("open", [filePath], { detached: true, stdio: "ignore" });
    child.unref();
  } else {
    const child = spawn("xdg-open", [filePath], { detached: true, stdio: "ignore" });
    child.unref();
  }
}

// Optional Codex desktop companion process supervisor
let codexHelperProc = null;

export function getCodexOverlayStatus() {
  const available = process.platform === "win32" && fs.existsSync(CODEX_HELPER_EXE);
  const running = Boolean(codexHelperProc && codexHelperProc.exitCode === null && !codexHelperProc.killed);
  return { available, running, exePath: CODEX_HELPER_EXE };
}

export function syncCodexOverlayProcess(enabled, cfg) {
  if (!enabled) {
    stopCodexOverlayProcess();
    return getCodexOverlayStatus();
  }
  if (process.platform !== "win32" || !fs.existsSync(CODEX_HELPER_EXE)) {
    return getCodexOverlayStatus();
  }
  syncCodexHelperConfig(cfg);
  if (codexHelperProc && codexHelperProc.exitCode === null && !codexHelperProc.killed) {
    return getCodexOverlayStatus();
  }
  try {
    const proc = spawn(CODEX_HELPER_EXE, [], {
      stdio: "ignore",
      windowsHide: true,
    });
    proc.on("exit", () => {
      if (codexHelperProc === proc) codexHelperProc = null;
    });
    codexHelperProc = proc;
  } catch {
    codexHelperProc = null;
  }
  return getCodexOverlayStatus();
}

export function stopCodexOverlayProcess() {
  if (!codexHelperProc) return;
  try {
    if (codexHelperProc.exitCode === null) {
      codexHelperProc.kill();
    }
  } catch {
    // Ignore
  }
  codexHelperProc = null;
}
