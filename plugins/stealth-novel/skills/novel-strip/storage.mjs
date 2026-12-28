import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const DATA_DIR = path.join(process.env.LOCALAPPDATA, "CodexNovelPlugin");
const DRAFT_PATH = path.join(DATA_DIR, "draft.tmp");

export function loadConfig() {
  const agPath = path.join(process.env.LOCALAPPDATA, "AntigravityStealthNovel", "config.json");
  const legacyPath = path.join(process.env.LOCALAPPDATA, "CodexDirectNovel", "config.json");
  const readJson = file => {
    try { return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")) : {}; }
    catch { return {}; }
  };
  const agCfg = readJson(agPath);
  const legacyCfg = readJson(legacyPath);
  const txtPath = agCfg.txtPath || legacyCfg.OutputTxtPath || path.join(os.homedir(), "Documents", "codex-novel.txt");
  if (!/^[a-z]:[\\/].*\.txt$/i.test(txtPath)) throw Error("需要本地 TXT 路径");
  const autoIndent = typeof agCfg.autoIndent === "boolean" ? agCfg.autoIndent : legacyCfg.AutoIndentParagraph === true;
  const showGuide = typeof agCfg.showGuide === "boolean" ? agCfg.showGuide : true;
  return {
    txtPath,
    autoIndent,
    showGuide,
    logPrefix: String(legacyCfg.LogPrefix || "[codex:idle]").slice(0, 32)
  };
}

export function countNonWhitespace(text) {
  let count = 0;
  for (const ch of text) if (!/[\s\x00-\x1f]/u.test(ch)) count++;
  return count;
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
  const content = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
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
  fs.appendFileSync(cfg.txtPath, `${leading}${line}${os.EOL}`, { encoding: "utf8", flush: true });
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

