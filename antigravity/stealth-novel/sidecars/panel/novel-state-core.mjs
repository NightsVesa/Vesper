import { randomUUID } from "node:crypto";
import { fileFingerprint } from "./storage-core.mjs";

export function createNovelStateCore({
  loadConfig,
  reloadConfigOnRead = false,
  includeRecent = false,
  store,
  draftStore,
}) {
  // draftVersion only changes when draft/append mutates draft state, so external
  // file edits, midnight rollovers, or UI config toggles never cause false draft conflicts.
  let draftVersion = randomUUID();
  let configVersion = randomUUID();
  let config = loadConfig();
  let draft = draftStore.loadDraft();

  function update(next) {
    if (!next || JSON.stringify(next) === JSON.stringify(config)) return;
    config = next;
    configVersion = randomUUID();
  }

  function maybeReloadConfig() {
    if (!reloadConfigOnRead) return;
    try {
      update(loadConfig());
    } catch {
      // Keep the last known valid config if the file is momentarily unavailable or invalid.
    }
  }

  function computeSyncToken() {
    maybeReloadConfig();
    return [draftVersion, configVersion, store.fingerprint(config.txtPath)].join("|");
  }

  function snapshot() {
    const syncToken = computeSyncToken();
    const stats = store.readTxtStats(config.txtPath, { includeRecent });
    return {
      config,
      stats,
      draft,
      version: draftVersion,
      syncToken,
      fileRevision: fileFingerprint(config.txtPath),
    };
  }

  function strip(lastSyncToken) {
    const syncToken = computeSyncToken();
    if (lastSyncToken && lastSyncToken === syncToken) return;
    const stats = store.readTxtStats(config.txtPath, { includeRecent: false });
    return {
      config: { showGuide: config.showGuide, logPrefix: config.logPrefix },
      stats: { totalChars: stats.totalChars, todayChars: stats.todayChars, lastTail: stats.lastTail },
      version: draftVersion,
      syncToken,
      fileRevision: fileFingerprint(config.txtPath),
      draft,
    };
  }

  function history(body = {}) {
    maybeReloadConfig();
    const { before, revision } = body && typeof body === "object" ? body : {};
    try {
      return store.readHistory(config.txtPath, before, revision);
    } catch (error) {
      console.error("[novel] history read failed", error?.code || error?.name);
      return { ok: false };
    }
  }

  function write(action, body) {
    if (!body || typeof body !== "object") return { ok: false };
    if (typeof body.text !== "string" || /[\r\n]/.test(body.text)) return { ok: false };
    maybeReloadConfig();

    const append = action === "append";
    const chapter = action === "chapter";
    if ((append || chapter || action === "draft") && body.version !== draftVersion) {
      return { ok: false, conflict: true };
    }
    if (chapter && body.revision !== fileFingerprint(config.txtPath)) {
      return { ok: false, conflict: true };
    }

    let warning;
    try {
      if (append || chapter) {
        const result = store.appendParagraph(config, body.text, { chapter });
        if (!result.ok) return { ok: false };
        warning = result.warning;
      } else if (action === "replace") {
        const result = store.replaceParagraph(config.txtPath, body);
        if (!result.ok) return result;
      } else if (action === "draft") {
        draftStore.saveDraft(body.text);
      } else {
        return { ok: false };
      }
    } catch (error) {
      console.error("[novel] write failed", action, error?.code || error?.name);
      return { ok: false };
    }

    if (action === "draft") {
      draftVersion = randomUUID();
      draft = body.text;
      return { ok: true, version: draftVersion, syncToken: computeSyncToken() };
    }

    // Editing a saved paragraph must leave the separate draft and draftVersion intact.
    if (append) {
      draftVersion = randomUUID();
      draft = "";
    }

    try {
      if (append) draftStore.saveDraft("");
      const stats = store.readTxtStats(config.txtPath, { includeRecent });
      return {
        ok: true,
        version: draftVersion,
        syncToken: computeSyncToken(),
        fileRevision: fileFingerprint(config.txtPath),
        warning,
        stats,
      };
    } catch (error) {
      console.error("[novel] post-commit sync failed", error?.code || error?.name);
      return {
        ok: true,
        version: draftVersion,
        syncToken: computeSyncToken(),
        fileRevision: fileFingerprint(config.txtPath),
        warning: append ? "已写入 · 请核对草稿" : chapter ? "已建章 · 统计未刷新" : "已修改 · 统计未刷新",
      };
    }
  }

  return {
    snapshot,
    strip,
    history,
    write,
    update,
    get config() { return config; },
    get version() { return draftVersion; },
    get syncToken() { return computeSyncToken(); },
  };
}
