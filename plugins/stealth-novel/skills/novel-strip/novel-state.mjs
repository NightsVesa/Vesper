import { createNovelStateCore } from "./novel-state-core.mjs";
import { draftStore, loadConfig, store } from "./storage.mjs";

export function createNovelState() {
  return createNovelStateCore({
    loadConfig,
    reloadConfigOnRead: true,
    includeRecent: false,
    store,
    draftStore,
  });
}
