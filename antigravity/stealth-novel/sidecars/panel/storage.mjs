import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import {
  countNonWhitespace,
  createDailyTracker,
  createDraftStore,
  createTxtStore,
  defaultTxtPath,
  ensureTxtFile,
  validateTxtPath,
  writeFileAtomic,
} from "./storage-core.mjs";

export const DATA_DIR = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), ".local", "share"),
  "AntigravityStealthNovel"
);
const CONFIG_PATH = path.join(DATA_DIR, "config.json");
const DRAFT_PATH = path.join(DATA_DIR, "draft.tmp");
const DAILY_PATH = path.join(DATA_DIR, "daily.json");
const OTHER_DAILY_PATH = path.join(DATA_DIR, "..", "CodexNovelPlugin", "daily.json");

const dailyTracker = createDailyTracker({ dailyPath: DAILY_PATH, otherDailyPath: OTHER_DAILY_PATH });
export const store = createTxtStore({ dailyTracker });
export const draftStore = createDraftStore(DRAFT_PATH);

export { countNonWhitespace, defaultTxtPath, ensureTxtFile, validateTxtPath };
export const readTxtStats = (filePath) => store.readTxtStats(filePath, { includeRecent: true });
export const readHistory = (filePath, before, revision) => store.readHistory(filePath, before, revision);
export const replaceParagraph = (filePath, payload) => store.replaceParagraph(filePath, payload);
export const appendParagraph = (cfg, rawText) => store.appendParagraph(cfg, rawText);
export const loadDraft = () => draftStore.loadDraft();
export const saveDraft = (text) => draftStore.saveDraft(text);

export function normalizeConfig(raw = {}, { strictPath = false } = {}) {
  let txtPath;
  if (typeof raw.txtPath === "string" && raw.txtPath.trim()) {
    if (strictPath) {
      txtPath = validateTxtPath(raw.txtPath);
    } else {
      try {
        txtPath = validateTxtPath(raw.txtPath);
      } catch {
        txtPath = defaultTxtPath();
      }
    }
  } else {
    txtPath = defaultTxtPath();
  }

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
  };
}

export function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8").replace(/^\uFEFF/, ""));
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
  writeFileAtomic(CONFIG_PATH, JSON.stringify(cfg, null, 2), { flush: true });
}

export function openTxtInEditor(filePath) {
  const validPath = validateTxtPath(filePath);
  ensureTxtFile(validPath);
  if (process.platform === "win32") {
    const powershell = path.join(
      process.env.SystemRoot || "C:\\Windows",
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe"
    );
    // Pass the path via environment variable so cmd/shell metacharacters (&, ^, %, parentheses) cannot break or inject commands.
    return promisify(execFile)(
      powershell,
      ["-NoProfile", "-NonInteractive", "-Command", "Invoke-Item -LiteralPath $env:VESPER_TXT -ErrorAction Stop"],
      {
        windowsHide: true,
        env: { ...process.env, VESPER_TXT: validPath },
      }
    );
  } else if (process.platform === "darwin") {
    const child = spawn("open", [validPath], { detached: true, stdio: "ignore" });
    child.unref();
  } else {
    const child = spawn("xdg-open", [validPath], { detached: true, stdio: "ignore" });
    child.unref();
  }
}
