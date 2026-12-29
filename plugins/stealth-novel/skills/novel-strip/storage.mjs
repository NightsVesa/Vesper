import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  countNonWhitespace,
  createDailyTracker,
  createDraftStore,
  createTxtStore,
  defaultTxtPath,
  ensureTxtFile,
  renameWithRetry,
  validateTxtPath,
  writeFileAtomic,
} from "./storage-core.mjs";

const LOCAL_APP_DATA = process.env.LOCALAPPDATA || path.join(os.homedir(), ".local", "share");
export const DATA_DIR = path.join(LOCAL_APP_DATA, "CodexNovelPlugin");
const DRAFT_PATH = path.join(DATA_DIR, "draft.tmp");
const DAILY_PATH = path.join(DATA_DIR, "daily.json");
const OTHER_DAILY_PATH = path.join(DATA_DIR, "..", "AntigravityStealthNovel", "daily.json");

const dailyTracker = createDailyTracker({ dailyPath: DAILY_PATH, otherDailyPath: OTHER_DAILY_PATH });
export const store = createTxtStore({ dailyTracker });
export const draftStore = createDraftStore(DRAFT_PATH);

export { countNonWhitespace, defaultTxtPath, ensureTxtFile, renameWithRetry, validateTxtPath, writeFileAtomic };
export const readTxtStats = (filePath) => store.readTxtStats(filePath, { includeRecent: false });
export const readHistory = (filePath, before, revision) => store.readHistory(filePath, before, revision);
export const replaceParagraph = (filePath, payload) => store.replaceParagraph(filePath, payload);
export const appendParagraph = (cfg, rawText) => store.appendParagraph(cfg, rawText);
export const loadDraft = () => draftStore.loadDraft();
export const saveDraft = (text) => draftStore.saveDraft(text);

export function loadConfig() {
  const agPath = path.join(LOCAL_APP_DATA, "AntigravityStealthNovel", "config.json");
  const legacyPath = path.join(LOCAL_APP_DATA, "CodexDirectNovel", "config.json");
  const readJson = file => {
    try {
      return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")) : {};
    } catch {
      return {};
    }
  };
  const agCfg = readJson(agPath);
  const legacyCfg = readJson(legacyPath);
  const rawTxtPath = agCfg.txtPath || legacyCfg.OutputTxtPath || defaultTxtPath();
  const txtPath = validateTxtPath(rawTxtPath, { allowTilde: true });
  const autoIndent = typeof agCfg.autoIndent === "boolean" ? agCfg.autoIndent : legacyCfg.AutoIndentParagraph === true;
  const showGuide = typeof agCfg.showGuide === "boolean" ? agCfg.showGuide : true;
  return {
    txtPath,
    autoIndent,
    showGuide,
    logPrefix: String(legacyCfg.LogPrefix || "[codex:idle]").slice(0, 32),
  };
}
