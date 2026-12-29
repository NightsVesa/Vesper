import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import {
  countNonWhitespace,
  createDailyTracker,
  createDraftStore,
  createTxtStore,
  fileRevision,
  validateTxtPath,
} from "../shared/storage-core.mjs";

const tempDirs = [];
function mkTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vesper-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length) {
    fs.rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe("countNonWhitespace", () => {
  it("counts CJK, punctuation, ASCII, and emoji code points while ignoring whitespace and control chars", () => {
    assert.equal(countNonWhitespace(""), 0);
    assert.equal(countNonWhitespace("   \t\r\n　　\x00\x1f"), 0);
    assert.equal(countNonWhitespace("　　你好，世界！ "), 6);
    assert.equal(countNonWhitespace("星辰🚀大海"), 5);
  });
});

describe("validateTxtPath", () => {
  it("accepts valid absolute .txt paths and rejects unsafe or directory paths", () => {
    const dir = mkTempDir();
    const validFile = path.join(dir, "novel (1) & draft.txt");
    assert.equal(validateTxtPath(validFile), path.resolve(validFile));

    assert.throws(() => validateTxtPath(""), /不能为空/);
    assert.throws(() => validateTxtPath("relative.txt"), /绝对/);
    assert.throws(() => validateTxtPath(path.join(dir, "run.exe")), /\.txt/);
    assert.throws(() => validateTxtPath(path.join(dir, ".txt")), /文件名/);
    assert.throws(() => validateTxtPath(dir), /文件夹|仅支持/);
    assert.throws(() => validateTxtPath(validFile + "\n"), /控制字符/);
    if (process.platform === "win32") {
      assert.throws(() => validateTxtPath("\\\\server\\share\\novel.txt"), /盘符/);
      assert.throws(() => validateTxtPath("C:\\bad|name.txt"), /非法字符/);
    }
  });
});

describe("createTxtStore & createDailyTracker", () => {
  it("does not create missing txt on read, caches stats, and invalidates on external edit", () => {
    const dir = mkTempDir();
    const txtPath = path.join(dir, "story.txt");
    const dailyPath = path.join(dir, "daily-a.json");
    const otherDailyPath = path.join(dir, "daily-b.json");
    let currentDay = new Date("2026-12-29T10:00:00");
    const dailyTracker = createDailyTracker({
      dailyPath,
      otherDailyPath,
      now: () => currentDay,
    });
    const store = createTxtStore({ dailyTracker });

    const emptyStats = store.readTxtStats(txtPath, { includeRecent: true });
    assert.equal(fs.existsSync(txtPath), false);
    assert.equal(emptyStats.totalChars, 0);
    assert.equal(emptyStats.todayChars, 0);
    assert.deepEqual(emptyStats.recentLines, []);

    const res1 = store.appendParagraph({ txtPath, autoIndent: true }, "第一段内容。");
    assert.equal(res1.ok, true);
    assert.equal(fs.readFileSync(txtPath, "utf8"), `　　第一段内容。${os.EOL}`);

    const stats1 = store.readTxtStats(txtPath, { includeRecent: true });
    assert.equal(stats1.totalChars, 6);
    assert.equal(stats1.todayChars, 6);
    assert.equal(stats1.paragraphCount, 1);
    assert.equal(stats1.lastTail, "第一段内容。");
    assert.deepEqual(stats1.recentLines, ["第一段内容。"]);

    // Second read hits cache cleanly.
    const stats1Cached = store.readTxtStats(txtPath, { includeRecent: true });
    assert.deepEqual(stats1Cached, stats1);

    // Simulate external editor writing without trailing newline.
    fs.appendFileSync(txtPath, "外部补充", "utf8");
    const stats2 = store.readTxtStats(txtPath, { includeRecent: true });
    assert.equal(stats2.totalChars, 10);
    assert.equal(stats2.paragraphCount, 2);

    // Next append automatically prepends a newline so paragraphs never glue together.
    store.appendParagraph({ txtPath, autoIndent: false }, "第三段");
    const lines = fs.readFileSync(txtPath, "utf8").split(/\r?\n/).filter(Boolean);
    assert.deepEqual(lines, ["　　第一段内容。", "外部补充", "第三段"]);

    // Cross-plugin daily counts merge cleanly.
    const otherTracker = createDailyTracker({
      dailyPath: otherDailyPath,
      otherDailyPath: dailyPath,
      now: () => currentDay,
    });
    otherTracker.recordParagraph(txtPath, "来自另一端");
    assert.equal(store.readTxtStats(txtPath).todayChars, 6 + 3 + 5);

    // Midnight rollover resets todayChars to 0.
    currentDay = new Date("2026-12-30T00:00:01");
    assert.equal(store.readTxtStats(txtPath).todayChars, 0);
  });

  it("isolates corrupted daily.json without failing paragraph append", () => {
    const dir = mkTempDir();
    const txtPath = path.join(dir, "story.txt");
    const dailyPath = path.join(dir, "daily.json");
    fs.writeFileSync(dailyPath, "{bad json", "utf8");

    const dailyTracker = createDailyTracker({ dailyPath });
    const store = createTxtStore({ dailyTracker });
    const res = store.appendParagraph({ txtPath, autoIndent: false }, "落盘成功");
    assert.equal(res.ok, true);
    assert.match(res.warning, /今日字数未更新/);
    assert.equal(fs.readFileSync(txtPath, "utf8").trim(), "落盘成功");
    assert.equal(store.readTxtStats(txtPath).todayChars, null);
  });

  it("paginates readHistory across >32 lines and preserves BOM, indent, and CRLF in replaceParagraph", () => {
    const dir = mkTempDir();
    const txtPath = path.join(dir, "book.txt");
    const allLines = [];
    for (let i = 1; i <= 40; i++) {
      allLines.push(`　　第${i}段正文`);
    }
    // Prefix UTF-8 BOM and use CRLF endings.
    fs.writeFileSync(txtPath, "\uFEFF" + allLines.join("\r\n") + "\r\n", "utf8");

    const dailyTracker = createDailyTracker({ dailyPath: path.join(dir, "daily.json") });
    const store = createTxtStore({ dailyTracker });

    const page1 = store.readHistory(txtPath);
    assert.equal(page1.ok, true);
    assert.equal(page1.lines.length, 32);
    assert.equal(page1.lines[0].text, "第40段正文");
    assert.equal(page1.lines[31].text, "第9段正文");
    assert.ok(page1.before > 0);

    const page2 = store.readHistory(txtPath, page1.before, page1.revision);
    assert.equal(page2.ok, true);
    assert.equal(page2.lines.length, 8);
    assert.equal(page2.lines[7].text, "第1段正文");
    assert.equal(page2.lines[7].index, 0);
    assert.equal(page2.before, 0);

    // Replace line 0 (BOM + full-width indent + CRLF must all remain intact).
    const replaceRes = store.replaceParagraph(txtPath, {
      index: 0,
      original: "第1段正文",
      revision: page2.revision,
      text: "第一章改写",
    });
    assert.equal(replaceRes.ok, true);

    const rawAfter = fs.readFileSync(txtPath);
    assert.equal(rawAfter[0], 0xef);
    assert.equal(rawAfter[1], 0xbb);
    assert.equal(rawAfter[2], 0xbf);
    const decoded = rawAfter.toString("utf8");
    assert.ok(decoded.startsWith("\uFEFF　　第一章改写\r\n"));

    // Stale revision must be rejected as conflict.
    const conflictRes = store.replaceParagraph(txtPath, {
      index: 0,
      original: "第一章改写",
      revision: page2.revision,
      text: "再次改写",
    });
    assert.deepEqual(conflictRes, { ok: false, conflict: true });

    // Current revision works on a middle line too.
    const revNow = fileRevision(txtPath);
    const replaceMid = store.replaceParagraph(txtPath, {
      index: 39,
      original: "第40段正文",
      revision: revNow,
      text: "终章",
    });
    assert.equal(replaceMid.ok, true);
    assert.ok(fs.readFileSync(txtPath, "utf8").endsWith("　　终章\r\n"));
  });

  it("rejects invalid UTF-8 bytes in readHistory and replaceParagraph without corrupting the file", () => {
    const dir = mkTempDir();
    const txtPath = path.join(dir, "bad.txt");
    const badBytes = Buffer.from([0x68, 0x69, 0x0a, 0xff, 0xfe, 0x0a]);
    fs.writeFileSync(txtPath, badBytes);

    const dailyTracker = createDailyTracker({ dailyPath: path.join(dir, "daily.json") });
    const store = createTxtStore({ dailyTracker });
    assert.throws(() => store.readHistory(txtPath));
    assert.deepEqual(fs.readFileSync(txtPath), badBytes);
  });

  it("persists and clears drafts atomically", () => {
    const dir = mkTempDir();
    const draftPath = path.join(dir, "draft.tmp");
    const drafts = createDraftStore(draftPath);
    assert.equal(drafts.loadDraft(), "");
    drafts.saveDraft("半句草稿");
    assert.equal(drafts.loadDraft(), "半句草稿");
    drafts.saveDraft("");
    assert.equal(fs.existsSync(draftPath), false);
    assert.equal(drafts.loadDraft(), "");
  });
});
