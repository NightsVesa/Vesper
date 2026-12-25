import { randomUUID } from "node:crypto";
import { appendParagraph, loadConfig, loadDraft, readTxtStats, saveDraft } from "./storage.mjs";

export function createNovelState() {
  let version = randomUUID();
  let config = loadConfig();
  let draft = loadDraft();

  function update(next) {
    if (JSON.stringify(next) === JSON.stringify(config)) return;
    config = next;
    version = randomUUID();
  }
  function snapshot() {
    update(loadConfig());
    return { config, stats: readTxtStats(config.txtPath), draft, version };
  }
  function strip(lastVersion) {
    if (lastVersion === version) return;
    const { stats } = snapshot();
    return {
      config: { showGuide: config.showGuide, logPrefix: config.logPrefix },
      stats: { totalChars: stats.totalChars, lastTail: stats.lastTail },
      version, draft
    };
  }
  function write(action, body) {
    if (body.version !== version) return { ok: false, conflict: true };
    if (typeof body.text !== "string" || /[\r\n]/.test(body.text)) return { ok: false };
    const append = action === "append";
    try {
      if (append) {
        if (!appendParagraph(config, body.text).ok) return { ok: false };
      } else {
        saveDraft(body.text);
      }
    } catch (error) {
      console.error("[novel] write failed", action, error.code);
      return { ok: false };
    }
    version = randomUUID();
    draft = append ? "" : body.text;
    if (!append) return { ok: true, version };
    // Never report a failed append after the file has already changed.
    try {
      saveDraft("");
      return { ok: true, version, stats: readTxtStats(config.txtPath) };
    } catch (error) {
      console.error("[novel] post-commit sync failed", error.code);
      return { ok: true, version, warning: true };
    }
  }
  return { snapshot, strip, write, update, get config() { return config; }, get version() { return version; } };
}
