import assert from "node:assert/strict";
import { setMaxListeners } from "node:events";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const writerSource = fs.readFileSync(path.join(root, "shared", "writer.js"), "utf8");
const flushMicrotasks = () => new Promise(r => setImmediate(r));

function loadWriterApi(timers = {}) {
  const ctx = {
    Date,
    Math,
    Array,
    Error,
    AbortController: class extends AbortController {
      constructor() {
        super();
        setMaxListeners(30, this.signal);
      }
    },
    setTimeout: timers.setTimeout ?? setTimeout,
    clearTimeout: timers.clearTimeout ?? clearTimeout,
  };
  vm.createContext(ctx);
  vm.runInContext(writerSource, ctx, { filename: "writer.js" });
  return ctx;
}

function createMockElement() {
  const et = new EventTarget();
  return {
    dataset: {},
    value: "",
    readOnly: false,
    selectionStart: 0,
    selectionEnd: 0,
    selectionDirection: "none",
    focused: false,
    focus() { this.focused = true; },
    blur() { this.focused = false; },
    setSelectionRange(start, end, dir = "none") {
      this.selectionStart = start;
      this.selectionEnd = end;
      this.selectionDirection = dir;
    },
    addEventListener: et.addEventListener.bind(et),
    removeEventListener: et.removeEventListener.bind(et),
    dispatchEvent: et.dispatchEvent.bind(et),
  };
}

function createKeyEvent(key, props = {}) {
  const ev = new Event("keydown", { cancelable: true });
  Object.assign(ev, {
    key,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    repeat: false,
    isComposing: false,
    keyCode: 0,
    stopPropagation() {},
    ...props,
  });
  return ev;
}

describe("writer.js state machine", () => {
  it("keeps chapter input separate across draft saves, hide, refresh, cancel and lost replies", async t => {
    const { createNovelWriter } = loadWriterApi();
    const zone = createMockElement(), input = createMockElement(), chapterButton = createMockElement();
    input.ownerDocument = new EventTarget();
    const calls = [];
    const writer = createNovelWriter({
      zone, input, chapterButton,
      request(action, body) {
        return new Promise((resolve, reject) => calls.push({ action, body, resolve, reject }));
      },
      render() {}, showStatus() {},
    });
    t.after(() => writer.dispose());
    const key = (name, props) => input.dispatchEvent(createKeyEvent(name, props));
    const shortcut = () => key("Enter", { ctrlKey: true, shiftKey: true });
    writer.accept({ version: "v1", draft: "", fileRevision: "r1" });
    zone.dispatchEvent(new Event("mouseenter"));
    input.value = "原草稿";
    input.dispatchEvent(new Event("input"));
    input.setSelectionRange(1, 2, "backward");
    shortcut();
    assert.equal(calls[0].action, "draft");
    calls[0].resolve({ ok: true, version: "v2" });
    await flushMicrotasks();
    assert.equal(chapterButton.textContent, "取消");
    assert.equal(input.value, "");
    assert.equal(writer.draft, "原草稿");
    input.value = "归途";
    input.dispatchEvent(new Event("input"));
    key("Enter", { isComposing: true });
    key("ArrowUp");
    zone.dispatchEvent(new Event("mouseleave"));
    zone.dispatchEvent(new Event("mouseenter"));
    writer.accept({ version: "v2", draft: "原草稿", fileRevision: "r1" });
    assert.equal(input.value, "归途");
    assert.equal(calls.length, 1);
    key("s", { ctrlKey: true });
    key("Enter");
    assert.equal(calls.length, 2);
    assert.equal(calls[1].action, "chapter");
    assert.deepEqual({ ...calls[1].body }, { text: "归途", version: "v2", revision: "r1" });
    calls[1].resolve({ ok: true, version: "v2", fileRevision: "r2" });
    await flushMicrotasks();
    assert.equal(input.value, "原草稿");
    assert.deepEqual([input.selectionStart, input.selectionEnd, input.selectionDirection], [1, 2, "backward"]);
    chapterButton.dispatchEvent(new Event("click"));
    key("Escape");
    assert.equal(input.value, "原草稿");
    assert.equal(zone.dataset.active, undefined);
    zone.dispatchEvent(new Event("mouseleave"));
    zone.dispatchEvent(new Event("mouseenter"));
    shortcut();
    key("Enter");
    assert.equal(calls[2].body.text, "");
    assert.equal(calls[2].body.revision, "r2");
    calls[2].reject(new Error("timeout"));
    await flushMicrotasks();
    key("Enter");
    assert.equal(calls.length, 3);
    key("ArrowDown", { ctrlKey: true });
    assert.equal(input.value, "原草稿");
    assert.equal(chapterButton.textContent, "＋章");
  });

  it("renderCharCount formats today and cumulative counts accurately", () => {
    const { renderCharCount } = loadWriterApi();
    const el = { textContent: "", title: "" };
    const total = renderCharCount(el, { totalChars: 100, todayChars: 20 }, "　你好 🚀 ");
    assert.equal(total, 103);
    assert.equal(el.textContent, "今日 20 · 累计 103");

    renderCharCount(el, { totalChars: 5, todayChars: null }, "");
    assert.equal(el.textContent, "今日 — · 累计 5");
  });

  it("queues Enter commits while a draft request is in flight and recovers on uncertain timeout", async () => {
    const scheduled = [];
    const { createNovelWriter } = loadWriterApi({
      setTimeout(fn, delay) {
        const id = scheduled.length + 1;
        scheduled.push({ id, fn, delay, cleared: false });
        return id;
      },
      clearTimeout(id) {
        const item = scheduled.find(x => x.id === id);
        if (item) item.cleared = true;
      },
    });

    const win = new EventTarget();
    const doc = new EventTarget();
    doc.hidden = false;
    doc.defaultView = win;
    const zone = createMockElement();
    const input = createMockElement();
    input.ownerDocument = doc;

    const calls = [];
    const statuses = [];
    let refreshForced = 0;

    const writer = createNovelWriter({
      zone,
      input,
      request(action, body) {
        return new Promise((resolve, reject) => {
          calls.push({ action, body, resolve, reject });
        });
      },
      render() {},
      showStatus(text, isErr) { statuses.push({ text, isErr }); },
      activeChanged() {},
      refresh(force) { if (force) refreshForced++; },
    });

    writer.accept({ version: "v1", draft: "", stats: { totalChars: 0, todayChars: 0 } });
    zone.dispatchEvent(new Event("mouseenter"));

    // Verify refreshAtMidnight scheduled delay >= 1000ms.
    const midnightJob = scheduled.find(x => !x.cleared);
    assert.ok(midnightJob && midnightJob.delay >= 1000);

    // Type text and fire debounced draft save.
    input.value = "第一段";
    input.dispatchEvent(new Event("input"));
    const draftJob = scheduled.at(-1);
    assert.equal(draftJob.delay, 150);
    draftJob.fn();

    assert.equal(calls.length, 1);
    assert.equal(calls[0].action, "draft");

    // While draft is in flight, press Enter to commit.
    input.dispatchEvent(createKeyEvent("Enter"));
    assert.equal(input.value, "");
    assert.equal(calls.length, 1);

    // Resolve draft -> queued append fires immediately with new version.
    calls[0].resolve({ ok: true, version: "v2" });
    await flushMicrotasks();
    assert.equal(calls.length, 2);
    assert.equal(calls[1].action, "append");
    assert.equal(calls[1].body.version, "v2");
    assert.equal(calls[1].body.text, "第一段");

    // Simulate network timeout on append -> text restored, uncertain status shown.
    calls[1].reject(new Error("timeout"));
    await flushMicrotasks();
    assert.equal(input.value, "第一段");
    assert.equal(statuses.at(-1).text, "请核对文件");
    assert.equal(statuses.at(-1).isErr, true);

    // Clearing the field exits uncertain mode and triggers forced refresh.
    input.value = "";
    input.dispatchEvent(new Event("input"));
    assert.equal(refreshForced, 1);
    writer.dispose();
  });

  it("supports history browsing, depth labels, IME guard, edit save, and Ctrl+Down discard", async () => {
    const scheduled = [];
    const { createNovelWriter } = loadWriterApi({
      setTimeout(fn, delay) {
        const id = scheduled.length + 1;
        scheduled.push({ id, fn, delay, cleared: false });
        return id;
      },
      clearTimeout(id) {
        const item = scheduled.find(x => x.id === id);
        if (item) item.cleared = true;
      },
    });
    const win = new EventTarget();
    const doc = new EventTarget();
    doc.hidden = false;
    doc.defaultView = win;
    const zone = createMockElement();
    const input = createMockElement();
    input.ownerDocument = doc;

    const requests = [];
    const statuses = [];
    const writer = createNovelWriter({
      zone,
      input,
      async request(action, body) {
        requests.push({ action, body });
        if (action === "history") {
          return {
            ok: true,
            before: 0,
            revision: "rev-1",
            lines: [
              { index: 1, text: "第二段" },
              { index: 0, text: "第一段" },
            ],
          };
        }
        if (action === "replace") {
          return { ok: true, version: "v1", fileRevision: "rev-2", stats: { totalChars: 8, todayChars: 8 } };
        }
        return { ok: true, version: "v1" };
      },
      render() {},
      showStatus(text, isErr) { statuses.push({ text, isErr }); },
      activeChanged() {},
      refresh() {},
    });

    writer.accept({ version: "v1", draft: "当前草稿", fileRevision: "rev-1" });
    zone.dispatchEvent(new Event("mouseenter"));
    input.setSelectionRange(2, 2, "forward");

    // IME composing ignores ArrowUp.
    input.dispatchEvent(new Event("compositionstart"));
    input.dispatchEvent(createKeyEvent("ArrowUp"));
    assert.equal(writer.label, "");
    input.dispatchEvent(new Event("compositionend"));

    // ArrowUp enters review -1.
    input.dispatchEvent(createKeyEvent("ArrowUp"));
    await flushMicrotasks();
    assert.equal(input.value, "第二段");
    assert.equal(writer.label, "[回看 -1]");
    assert.equal(writer.draft, "当前草稿");

    // ArrowUp again goes to -2.
    input.dispatchEvent(createKeyEvent("ArrowUp"));
    await flushMicrotasks();
    assert.equal(input.value, "第一段");
    assert.equal(writer.label, "[回看 -2]");

    // Editing changes label to [修改* -2] and blocks ArrowDown until saved or discarded.
    input.value = "第一段改";
    input.dispatchEvent(new Event("input"));
    assert.equal(writer.label, "[修改* -2]");

    input.dispatchEvent(createKeyEvent("ArrowDown"));
    assert.equal(statuses.at(-1).text, "先保存或 Ctrl+↓ 放弃");

    // Ctrl+Down discards edit and restores draft + cursor position.
    input.dispatchEvent(createKeyEvent("ArrowDown", { ctrlKey: true }));
    assert.equal(writer.label, "");
    assert.equal(input.value, "当前草稿");
    assert.equal(input.selectionStart, 2);

    // Re-enter review -1, edit, and save via Enter.
    input.dispatchEvent(createKeyEvent("ArrowUp"));
    await flushMicrotasks();
    input.value = "第二段新内容";
    input.dispatchEvent(new Event("input"));
    input.dispatchEvent(createKeyEvent("Enter"));
    await flushMicrotasks();

    const replaceCall = requests.find(r => r.action === "replace");
    assert.ok(replaceCall);
    assert.equal(replaceCall.body.index, 1);
    assert.equal(replaceCall.body.original, "第二段");
    assert.equal(replaceCall.body.text, "第二段新内容");
    assert.equal(replaceCall.body.revision, "rev-1");
    assert.equal(input.value, "当前草稿");
    assert.equal(statuses.at(-1).text, "已修改");

    writer.dispose();
  });
});
