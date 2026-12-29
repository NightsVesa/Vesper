import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const RETRYABLE_RENAME_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);
const sleepBuffer = new Int32Array(new SharedArrayBuffer(4));

function sleepSync(ms) {
  Atomics.wait(sleepBuffer, 0, 0, ms);
}

export function renameWithRetry(from, to, attempts = 6) {
  for (let i = 0; i < attempts; i++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (error) {
      if (!RETRYABLE_RENAME_CODES.has(error?.code) || i === attempts - 1) throw error;
      sleepSync(25 * (i + 1));
    }
  }
}

export function writeFileAtomic(filePath, content, { flush = true } = {}) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temp = `${filePath}.${randomUUID()}.tmp`;
  const fd = fs.openSync(temp, "wx");
  let replaced = false;
  try {
    try {
      fs.writeFileSync(fd, content, "utf8");
      if (flush) fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    renameWithRetry(temp, filePath);
    replaced = true;
  } finally {
    if (!replaced) fs.rmSync(temp, { force: true });
  }
}

export function defaultTxtPath() {
  const docs = path.join(os.homedir(), "Documents");
  if (fs.existsSync(docs)) return path.join(docs, "codex-novel.txt");
  return path.join(os.homedir(), "codex-novel.txt");
}

export function validateTxtPath(inputPath, { allowTilde = true, platform = process.platform } = {}) {
  if (typeof inputPath !== "string") throw new Error("请输入有效的本地 .txt 文件路径");
  if (/[\x00-\x1f]/.test(inputPath)) throw new Error("文件路径不能包含控制字符");
  let raw = inputPath.trim();
  if (!raw) throw new Error("文件路径不能为空");
  if (allowTilde && (raw.startsWith("~/") || raw.startsWith("~\\"))) {
    raw = path.join(os.homedir(), raw.slice(2));
  }
  if (platform === "win32") {
    if (!/^[a-z]:[\\/]/i.test(raw)) {
      throw new Error("请使用盘符开头的本地绝对 .txt 路径（如 C:\\Users\\...\\novel.txt）");
    }
    if (/[<>|"?*]/.test(raw.slice(2))) {
      throw new Error("文件路径包含非法字符");
    }
  } else if (!path.isAbsolute(raw)) {
    throw new Error("请使用绝对 .txt 文件路径");
  }
  const resolved = path.resolve(raw);
  if (platform === "win32" && !/^[a-z]:[\\/].+\.txt$/i.test(resolved)) {
    throw new Error("仅支持本地 .txt 文件路径");
  }
  if (platform !== "win32" && !/\.txt$/i.test(resolved)) {
    throw new Error("仅支持 .txt 文件路径");
  }
  if (path.basename(resolved).toLowerCase() === ".txt") {
    throw new Error("文件名不能仅为空扩展名 .txt");
  }
  try {
    if (fs.statSync(resolved).isDirectory()) {
      throw new Error("目标路径是文件夹，请指定 .txt 文件");
    }
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  return resolved;
}

export function countNonWhitespace(text) {
  if (!text) return 0;
  let count = 0;
  for (const _ of text.replace(/[\s\x00-\x1f]+/gu, "")) count++;
  return count;
}

export function fileRevision(filePath) {
  const { dev, ino, size, mtimeNs, ctimeNs } = fs.statSync(filePath, { bigint: true });
  return [dev, ino, size, mtimeNs, ctimeNs].join("-");
}

export function fileFingerprint(filePath) {
  try {
    return fileRevision(filePath);
  } catch (error) {
    if (error?.code === "ENOENT") return "";
    return "err:" + (error?.code || error?.name || "unknown");
  }
}

// Each plugin writes only its own counts, even when both share a TXT.
export function readDailyCounts(file, day) {
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return {};
    throw error;
  }
  if (data?.day !== day) return {};
  const { counts } = data;
  if (!counts || typeof counts !== "object" || Array.isArray(counts) ||
      !Object.values(counts).every(n => Number.isSafeInteger(n) && n >= 0)) {
    throw new Error("Invalid daily counts");
  }
  return counts;
}

export function createDailyTracker({ dailyPath, otherDailyPath, now = () => new Date() }) {
  function dayKey() {
    return now().toDateString();
  }
  function pathKey(filePath) {
    return path.resolve(filePath).toLowerCase();
  }
  function todayChars(filePath) {
    const day = dayKey();
    const key = pathKey(filePath);
    try {
      const own = readDailyCounts(dailyPath, day)[key] ?? 0;
      const other = otherDailyPath ? (readDailyCounts(otherDailyPath, day)[key] ?? 0) : 0;
      return own + other;
    } catch (error) {
      console.error("[novel] daily count unavailable", error?.code || error?.name);
      return null;
    }
  }
  function recordParagraph(filePath, text) {
    const day = dayKey();
    const key = pathKey(filePath);
    const counts = readDailyCounts(dailyPath, day);
    counts[key] = (counts[key] ?? 0) + countNonWhitespace(text);
    writeFileAtomic(dailyPath, JSON.stringify({ day, counts }), { flush: true });
  }
  function fingerprint() {
    return [dayKey(), fileFingerprint(dailyPath), otherDailyPath ? fileFingerprint(otherDailyPath) : ""].join("|");
  }
  return { todayChars, recordParagraph, fingerprint };
}

export function ensureTxtFile(filePath) {
  const dir = path.dirname(filePath);
  if (dir && !fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(filePath)) fs.closeSync(fs.openSync(filePath, "a"));
}

const chapterHeading = /^第([0-9０-９零〇一二两三四五六七八九十百千万]+)章(?:\s|$)/u;

function chapterNumber(raw) {
  const digits = raw.normalize("NFKC").replaceAll("〇", "零").replaceAll("两", "二")
    .replace(/[零一二三四五六七八九]/gu, ch => String("零一二三四五六七八九".indexOf(ch)));
  if (/^\d+$/.test(digits)) return BigInt(digits);
  const units = { 十: 10, 百: 100, 千: 1000 };
  let total = 0, section = 0, digit = 0;
  for (const ch of digits) {
    if (ch === "万") {
      total += (section + digit || 1) * 10000;
      section = 0;
    } else if (units[ch]) {
      section += (digit || 1) * units[ch];
    } else {
      digit = Number(ch);
      continue;
    }
    digit = 0;
  }
  return BigInt(total + section + digit);
}

function chapterTitle(filePath, title) {
  if (chapterHeading.test(title)) return title;
  let previous = 0n;
  if (fs.existsSync(filePath)) {
    const content = new TextDecoder("utf-8", { fatal: true }).decode(fs.readFileSync(filePath));
    const rows = content.split("\n");
    for (let i = rows.length - 1; i >= 0; i--) {
      const match = chapterHeading.exec(rows[i].trim());
      if (match) {
        previous = chapterNumber(match[1]);
        break;
      }
    }
  }
  return `第${previous + 1n}章` + (title ? " " + title : "");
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

export function createTxtStore({ dailyTracker }) {
  let statsCache = null;

  function readTxtStats(filePath, { includeRecent = false } = {}) {
    let rev = "";
    try {
      rev = fileRevision(filePath);
    } catch (error) {
      if (error?.code === "ENOENT") {
        const empty = {
          filePath,
          fileName: path.basename(filePath),
          totalChars: 0,
          todayChars: dailyTracker.todayChars(filePath),
          paragraphCount: 0,
          lastTail: "",
        };
        if (includeRecent) empty.recentLines = [];
        return empty;
      }
      throw error;
    }

    let parsed;
    if (statsCache && statsCache.filePath === filePath && statsCache.rev === rev) {
      parsed = statsCache.parsed;
    } else {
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
      parsed = {
        totalChars,
        paragraphCount: lines.length,
        lastTail,
        recentLines: lines.slice(-5),
      };
      statsCache = { filePath, rev, parsed };
    }

    const result = {
      filePath,
      fileName: path.basename(filePath),
      totalChars: parsed.totalChars,
      todayChars: dailyTracker.todayChars(filePath),
      paragraphCount: parsed.paragraphCount,
      lastTail: parsed.lastTail,
    };
    if (includeRecent) result.recentLines = parsed.recentLines;
    return result;
  }

  function readHistory(filePath, before, revision) {
    if (before !== undefined && (!Number.isSafeInteger(before) || before < 0)) return { ok: false };
    if (!fs.existsSync(filePath)) return { ok: true, lines: [], before: 0 };
    const current = fileRevision(filePath);
    if (before !== undefined && revision !== current) return { ok: false, conflict: true };
    const content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(filePath));
    const rows = content.split("\n");
    const lines = [];
    let index = Math.min(before ?? rows.length, rows.length);
    while (index > 0 && lines.length < 32) {
      const text = rows[--index].trim();
      if (text.includes("\r")) return { ok: false };
      if (text) lines.push({ index, text });
    }
    return { ok: true, lines, before: index, revision: current };
  }

  function replaceParagraph(filePath, { index, original, revision, text }) {
    if (!Number.isSafeInteger(index) || index < 0 || typeof text !== "string" || !text.trim()) {
      return { ok: false };
    }
    const target = fs.realpathSync(filePath);
    const conflict = { ok: false, conflict: true };
    if (fileRevision(target) !== revision) return conflict;
    // Never re-encode invalid bytes or drop a BOM when replacing a single line.
    const content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(target));
    const rows = content.split("\n");
    const row = rows[index];
    if (!row || !original || row.trim() !== original || original.includes("\r")) return conflict;
    const start = row.indexOf(original);
    rows[index] = row.slice(0, start) + text.trim() + row.slice(start + original.length);

    const temp = `${target}.${randomUUID()}.tmp`;
    const fd = fs.openSync(temp, "wx");
    let replaced = false;
    try {
      try {
        fs.writeFileSync(fd, rows.join("\n"), "utf8");
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      if (fileRevision(target) !== revision) return conflict;
      renameWithRetry(temp, target);
      replaced = true;
      statsCache = null;
      return { ok: true };
    } finally {
      if (!replaced) fs.rmSync(temp, { force: true });
    }
  }

  function appendParagraph(cfg, rawText, { chapter = false } = {}) {
    const text = typeof rawText === "string" ? rawText.trim() : "";
    const trimmed = chapter ? chapterTitle(cfg.txtPath, text) : text;
    if (!trimmed) {
      return { ok: false, stats: readTxtStats(cfg.txtPath) };
    }
    ensureTxtFile(cfg.txtPath);
    const line = cfg.autoIndent && !chapter ? `　　${trimmed}` : trimmed;
    const leading = needsLeadingNewline(cfg.txtPath) ? os.EOL : "";
    fs.appendFileSync(cfg.txtPath, `${leading}${line}${os.EOL}`, { encoding: "utf8", flush: true });
    statsCache = null;
    // A counter failure must never cause a committed paragraph to be retried.
    try {
      dailyTracker.recordParagraph(cfg.txtPath, trimmed);
    } catch (error) {
      console.error("[novel] daily count update failed", error?.code || error?.name);
      return { ok: true, warning: "已写入 · 今日字数未更新" };
    }
    return { ok: true };
  }

  function fingerprint(filePath) {
    return fileFingerprint(filePath) + "|" + dailyTracker.fingerprint();
  }

  return { readTxtStats, readHistory, replaceParagraph, appendParagraph, fingerprint };
}

export function createDraftStore(draftPath) {
  function loadDraft() {
    try {
      return fs.readFileSync(draftPath, "utf8");
    } catch (error) {
      if (error?.code === "ENOENT") return "";
      throw error;
    }
  }
  function saveDraft(text) {
    if (!text) {
      fs.rmSync(draftPath, { force: true });
      return;
    }
    writeFileAtomic(draftPath, text, { flush: true });
  }
  return { loadDraft, saveDraft };
}
