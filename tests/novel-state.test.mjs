import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { createNovelStateCore } from "../shared/novel-state-core.mjs";
import {
  createDailyTracker,
  createDraftStore,
  createTxtStore,
} from "../shared/storage-core.mjs";

const tempDirs = [];
function mkTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vesper-state-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length) {
    fs.rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

function setupState() {
  const dir = mkTempDir();
  const txtPath = path.join(dir, "novel.txt");
  let cfg = { txtPath, autoIndent: false, showGuide: true, logPrefix: "[ag:idle]" };
  const dailyTracker = createDailyTracker({ dailyPath: path.join(dir, "daily.json") });
  const store = createTxtStore({ dailyTracker });
  const draftStore = createDraftStore(path.join(dir, "draft.tmp"));
  const novel = createNovelStateCore({
    loadConfig: () => ({ ...cfg }),
    reloadConfigOnRead: true,
    includeRecent: true,
    store,
    draftStore,
  });
  return {
    dir,
    txtPath,
    novel,
    setCfg(patch) { cfg = { ...cfg, ...patch }; },
  };
}

describe("createNovelStateCore", () => {
  it("numbers chapters from the last heading without committing or indenting the draft", () => {
    const { dir, txtPath, novel, setCfg } = setupState();
    setCfg({ autoIndent: true });
    const { version } = novel.write("draft", { text: "继续写", version: novel.version });
    const chapter = text => novel.write("chapter", { text, version, revision: novel.strip().fileRevision });
    assert.equal(chapter("").stats.lastTail, "第1章");
    fs.appendFileSync(txtPath, "　　第十二章 夜航\r\n第99章不是标题");
    const next = chapter("  归途  ");
    assert.equal(next.stats.lastTail, "第13章 归途");
    assert.equal(next.stats.todayChars, 9);
    assert.equal(next.version, version);
    assert.equal(chapter("第十五章 远方").stats.lastTail, "第十五章 远方");
    assert.equal(chapter("").stats.lastTail, "第16章");
    assert.equal(novel.snapshot().draft, "继续写");
    assert.equal(fs.readFileSync(path.join(dir, "draft.tmp"), "utf8"), "继续写");
    assert.equal(novel.write("append", { version, text: "继续写" }).ok, true);
    assert.deepEqual(fs.readFileSync(txtPath, "utf8").trimEnd().split(/\r?\n/), [
      "第1章", "　　第十二章 夜航", "第99章不是标题", "第13章 归途", "第十五章 远方", "第16章", "　　继续写",
    ]);
  });

  it("rejects stale and multiline chapter submissions without touching the file", () => {
    const { txtPath, novel } = setupState();
    const { version, fileRevision: revision } = novel.strip();
    assert.equal(novel.write("chapter", { text: "a\nb", version, revision }).ok, false);
    assert.equal(fs.existsSync(txtPath), false);
    fs.writeFileSync(txtPath, "外部正文");
    assert.equal(novel.write("chapter", { text: "标题", version, revision }).conflict, true);
    assert.equal(fs.readFileSync(txtPath, "utf8"), "外部正文");
  });

  it("detects concurrent draft conflicts while preventing false conflicts from config or external txt edits", () => {
    const { txtPath, novel, setCfg } = setupState();
    const snap1 = novel.snapshot();
    const v1 = snap1.version;
    const token1 = snap1.syncToken;

    // External write to TXT updates syncToken without changing draftVersion.
    fs.writeFileSync(txtPath, "外部写入的一段\n", "utf8");
    const stripUpdate = novel.strip(token1);
    assert.ok(stripUpdate, "strip() should emit updated stats on external TXT edit");
    assert.equal(stripUpdate.stats.totalChars, 7);
    assert.equal(stripUpdate.version, v1, "draftVersion must stay unchanged on external TXT edit");

    // In-flight draft sent with v1 still succeeds cleanly.
    const draftRes = novel.write("draft", { text: "草稿一", version: v1 });
    assert.equal(draftRes.ok, true);
    assert.notEqual(draftRes.version, v1);

    // Stale draft from another view using old v1 IS properly rejected as conflict.
    const conflictRes = novel.write("draft", { text: "冲突草稿", version: v1 });
    assert.deepEqual(conflictRes, { ok: false, conflict: true });

    // Config change updates syncToken without invalidating draftVersion or paragraph edits.
    const hist = novel.history({});
    assert.equal(hist.ok, true);
    assert.equal(hist.lines[0].text, "外部写入的一段");

    setCfg({ showGuide: false });
    const afterCfgToken = novel.syncToken;
    assert.notEqual(afterCfgToken, draftRes.syncToken);
    assert.equal(novel.version, draftRes.version);

    // Replacing a saved paragraph succeeds even after config changed, and leaves draft intact.
    const replaceRes = novel.write("replace", {
      index: hist.lines[0].index,
      original: hist.lines[0].text,
      revision: hist.revision,
      text: "已修改的正文",
    });
    assert.equal(replaceRes.ok, true);
    assert.equal(novel.snapshot().draft, "草稿一");
    assert.equal(fs.readFileSync(txtPath, "utf8").trim(), "已修改的正文");
  });

  it("clears draft on append and rejects stale replace when txt actually changed", () => {
    const { txtPath, novel } = setupState();
    const v0 = novel.snapshot().version;
    const d1 = novel.write("draft", { text: "待提交段落", version: v0 });
    assert.equal(d1.ok, true);

    const a1 = novel.write("append", { text: "待提交段落", version: d1.version });
    assert.equal(a1.ok, true);
    assert.equal(novel.snapshot().draft, "");
    assert.equal(a1.stats.totalChars, 5);
    assert.equal(a1.stats.todayChars, 5);

    const hist = novel.history({});
    // Append a second paragraph so the file revision actually changes.
    const a2 = novel.write("append", { text: "第二段", version: a1.version });
    assert.equal(a2.ok, true);

    const staleReplace = novel.write("replace", {
      index: hist.lines[0].index,
      original: hist.lines[0].text,
      revision: hist.revision,
      text: "覆盖尝试",
    });
    assert.deepEqual(staleReplace, { ok: false, conflict: true });
    assert.equal(fs.readFileSync(txtPath, "utf8").split(/\r?\n/).filter(Boolean).length, 2);
  });
});
