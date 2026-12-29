function renderCharCount(element, stats, draft) {
  let draftChars = 0;
  if (draft) {
    for (const _ of draft.replace(/[\s\x00-\x1f]+/gu, "")) draftChars++;
  }
  const total = stats.totalChars + draftChars;
  const today = stats.todayChars?.toLocaleString() ?? "—";
  element.textContent = "今日 " + today + " · 累计 " + total.toLocaleString();
  element.title = "今日已保存 " + today + " 字，累计 " + total.toLocaleString() + " 字（含草稿）";
  return total;
}

// Shared by the side panel and the isolated composer frame.
function createNovelWriter({ zone, input, chapterButton, request, render, showStatus, activeChanged, refresh }) {
  const doc = input.ownerDocument;
  const hostDoc = typeof document !== "undefined" ? document : doc;
  const win = doc.defaultView;
  const events = new AbortController();
  const opts = { signal: events.signal };
  let version, fileRevision, saved = "", active = false, composing = false;
  let suppressed = false, draftTimer, busy = false;
  const commits = [];
  let dirty = false, conflict = false, uncertain = false;

  // Switch modes only after the draft and any queued appends are safe.
  let review, target = 0, chapter, pendingChapter = false;
  function selection() {
    return { start: input.selectionStart, end: input.selectionEnd, direction: input.selectionDirection };
  }
  function restoreSelection({ start, end, direction }) {
    input.setSelectionRange(start, end, direction);
  }
  function setChapter(next) {
    chapter = next;
    if (chapterButton) {
      chapterButton.textContent = chapter ? "取消" : "＋章";
      chapterButton.title = chapter ? "取消新建章节 (Ctrl+↓)" : "新建章节 (Ctrl+Shift+Enter)";
    }
  }
  function startChapter() {
    if (!active || composing || input.readOnly || chapter) return;
    if (review || target) return showStatus(edited() ? "请先保存修改" : "先按 Ctrl+↓ 返回草稿", true);
    if (conflict || uncertain) return showStatus(uncertain ? "请核对文件" : "草稿冲突 · 请先复制", true);
    if (busy || dirty) {
      pendingChapter = input.readOnly = true;
      void flush();
      return;
    }
    setChapter({ ...selection(), revision: fileRevision });
    input.value = "";
    render();
  }
  function currentLine() {
    return review?.lines[review.depth - 1];
  }
  function edited() {
    const line = currentLine();
    return Boolean(line && input.value !== line.text);
  }
  function returnToDraft(state) {
    target = 0;
    const previous = chapter || review;
    if (!previous) return;
    if (chapter) setChapter(undefined);
    review = undefined;
    input.value = saved;
    restoreSelection(previous);
    render(state);
  }

  async function browse() {
    if (!target) return returnToDraft();
    if (busy || review?.loading) return;
    if (dirty) return flush();
    review ??= { depth: 0, lines: [], ...selection() };
    const view = review;
    while (target > view.lines.length && view.before !== 0) {
      view.loading = true;
      let page;
      try {
        page = await request("history", {
          before: view.before, revision: view.revision,
        });
      } catch {
        // Keep the visible line on a timeout, just as on a rejected read.
      }
      view.loading = false;
      if (review !== view) return;
      if (!page?.ok) {
        target = view.depth;
        if (!target) returnToDraft();
        showStatus(page?.conflict ? "正文已变化 · 请重新回看" : "读取失败", true);
        return;
      }
      view.lines.push(...page.lines);
      view.before = page.before;
      view.revision = page.revision;
    }
    target = Math.min(target, view.lines.length);
    if (!target) {
      returnToDraft();
      showStatus("暂无正文");
      return;
    }
    if (target === view.depth) return;
    view.depth = target;
    input.value = currentLine().text;
    if (active) input.setSelectionRange(input.value.length, input.value.length);
    render();
  }

  async function saveChapter() {
    if (chapter.uncertain) return showStatus("请核对文件 · Ctrl+↓ 返回", true);
    busy = input.readOnly = true;
    let res;
    try {
      res = await request("chapter", { text: input.value, version, revision: chapter.revision });
    } catch {
      // A lost reply can mean the heading is already in the file.
      chapter.uncertain = true;
      return showStatus("请核对文件 · Ctrl+↓ 返回", true);
    } finally {
      busy = input.readOnly = false;
    }
    if (!res?.ok) {
      if (res?.conflict) refresh?.(true);
      return showStatus(res?.conflict ? "内容已变 · 请复制章名后重建" : "新建失败", true);
    }
    fileRevision = res.fileRevision;
    returnToDraft(res);
    showStatus(res.warning || "已建章", !!res.warning);
  }

  async function saveEdit() {
    if (!edited()) return returnToDraft();
    const { index, text } = currentLine();
    const trimmed = input.value.trim();
    if (!trimmed) return showStatus("段落不能为空", true);
    if (trimmed === text) return returnToDraft();
    busy = input.readOnly = true;
    try {
      const res = await request("replace", {
        revision: review.revision, index, original: text, text: input.value,
      });
      if (!res?.ok) {
        showStatus(res?.conflict ? "正文已变化 · 请先复制" : "修改失败", true);
        return;
      }
      if (res.version) version = res.version;
      fileRevision = res.fileRevision;
      returnToDraft(res);
      showStatus(res.warning || "已修改", !!res.warning);
    } catch {
      showStatus("请核对文件", true);
    } finally {
      busy = input.readOnly = false;
    }
  }

  function accept(state) {
    if (!state || !state.version) return;
    if (busy) return;
    fileRevision = state.fileRevision;
    if (!dirty) {
      version = state.version;
      saved = state.draft;
      if (review && !edited() && review.revision && state.fileRevision && state.fileRevision !== review.revision) {
        return returnToDraft(state);
      }
      if (!review && !chapter && input.value !== saved) input.value = saved;
    } else if (version !== state.version) {
      if (saved === state.draft && !uncertain && !conflict) version = state.version;
      else {
        conflict = true;
        showStatus("草稿冲突 · 请先复制", true);
      }
    }
    render(state);
  }

  async function flush(commit = false) {
    clearTimeout(draftTimer);
    if (!version) return;
    if (conflict || uncertain) {
      showStatus(uncertain ? "请核对文件" : "草稿冲突 · 请先复制", true);
      return;
    }
    // Freeze the line on Enter, including while an earlier draft is still in flight.
    if (commit && input.value.trim()) {
      commits.push(input.value);
      input.value = "";
    }
    if (busy || (!dirty && !commits.length)) return;
    busy = true;
    const append = commits.length > 0;
    const value = append ? commits.shift() : input.value;
    let failed = false;
    let answered = false;
    try {
      const res = await request(append ? "append" : "draft", { text: value, version });
      answered = true;
      if (!res?.ok) {
        conflict = !!res?.conflict;
        throw new Error("Rejected");
      }
      version = res.version;
      saved = append ? "" : value;
      dirty = input.value !== saved;
      if (append) {
        fileRevision = res.fileRevision;
        render(res);
        showStatus(res.warning || "saved", !!res.warning);
      }
    } catch {
      failed = true;
      if (append && !answered) uncertain = true;
      input.value = (append ? value : "") + commits.splice(0).join("") + input.value;
      dirty = true;
      render();
      showStatus(conflict ? "草稿冲突 · 请先复制" : uncertain ? "请核对文件" : "写入失败", true);
    } finally {
      busy = false;
      if (!failed && (commits.length || dirty)) void flush();
      else if (pendingChapter) {
        pendingChapter = input.readOnly = false;
        if (!failed) startChapter();
      } else if (!failed && target && active) void browse();
      else if (!failed && !active) refresh?.();
      if (failed) target = 0;
    }
  }

  let midnightTimer;
  function refreshAtMidnight() {
    clearTimeout(midnightTimer);
    const midnight = new Date();
    midnight.setHours(24, 0, 0, 0);
    // Add a small buffer past 00:00:00 so timer jitter never spins at 23:59:59.999.
    const delay = Math.max(1000, midnight.getTime() - Date.now() + 250);
    midnightTimer = setTimeout(() => {
      refresh?.();
      refreshAtMidnight();
    }, delay);
  }

  function activate() {
    if (active || suppressed || !version || hostDoc.hidden) return;
    active = true;
    zone.dataset.active = "true";
    activeChanged?.(true);
    const cursor = selection();
    input.focus({ preventScroll: true });
    restoreSelection(cursor);
    refreshAtMidnight();
    refresh?.();
    if (conflict || uncertain) showStatus(uncertain ? "请核对文件" : "草稿冲突 · 请先复制", true);
  }

  function hide(block = false) {
    if (!active) return;
    active = false;
    clearTimeout(midnightTimer);
    suppressed = block;
    delete zone.dataset.active;
    input.blur();
    composing = false;
    activeChanged?.(false, block);
    if (pendingChapter) pendingChapter = input.readOnly = false;
    if (!edited() && !input.readOnly && (!chapter || block)) returnToDraft();
    if (dirty) void flush();
  }

  zone.addEventListener("mouseenter", activate, opts);
  zone.addEventListener("mouseleave", () => { suppressed = false; hide(); }, opts);
  setChapter(undefined);
  chapterButton?.addEventListener("mousedown", e => e.preventDefault(), opts);
  chapterButton?.addEventListener("click", () => {
    if (input.readOnly || composing) return;
    if (chapter) returnToDraft();
    else startChapter();
  }, opts);
  input.addEventListener("blur", () => hide(), opts);
  win?.addEventListener("blur", () => hide(), opts);
  hostDoc.addEventListener("visibilitychange", () => { if (hostDoc.hidden) hide(); }, opts);
  input.addEventListener("compositionstart", () => { composing = true; }, opts);
  input.addEventListener("compositionend", () => { composing = false; }, opts);
  input.addEventListener("input", () => {
    if (chapter) return;
    target = review?.depth ?? 0;
    if (currentLine()) {
      render();
      return;
    }
    review = undefined;
    if ((uncertain || conflict) && !input.value) {
      // After copying the local text, clearing the field reloads the stored draft.
      uncertain = conflict = dirty = false;
      clearTimeout(draftTimer);
      refresh?.(true);
      return;
    }
    dirty = true;
    render();
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => void flush(), 150);
  }, opts);

  for (const name of ["keydown", "keypress", "keyup"]) {
    input.addEventListener(name, e => {
      e.stopPropagation();
      if (name !== "keydown") return;
      if (e.key === "Escape") {
        e.preventDefault();
        hide(true);
        return;
      }
      if (composing || e.isComposing || e.keyCode === 229) return;
      if (input.readOnly) {
        e.preventDefault();
        return;
      }
      if (e.key === "Enter" && e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        if (!e.repeat) startChapter();
        return;
      }
      if (e.key === "ArrowDown" && e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey && (review || chapter)) {
        e.preventDefault();
        returnToDraft();
        return;
      }
      if ((e.key === "ArrowUp" || e.key === "ArrowDown") &&
          !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
        if (chapter) return;
        if (edited()) {
          if (!e.repeat) showStatus("先保存或 Ctrl+↓ 放弃", true);
          return;
        }
        if (conflict || uncertain) return;
        target = Math.max(0, target + (e.key === "ArrowUp" ? 1 : -1));
        void browse();
        return;
      }
      if (e.key === "Enter" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s")) {
        e.preventDefault();
        if (e.repeat) return;
        if (chapter) void saveChapter();
        else if (review) void saveEdit();
        else if (!target && input.value.trim()) void flush(true);
      }
    }, opts);
  }

  return {
    accept,
    hide,
    get draft() { return chapter || currentLine() ? saved : input.value; },
    get creatingChapter() { return !!chapter; },
    get label() {
      if (chapter) return "[新建章节]";
      if (!currentLine()) return "";
      return edited() ? `[修改* -${review.depth}]` : `[回看 -${review.depth}]`;
    },
    dispose() {
      hide();
      clearTimeout(draftTimer);
      clearTimeout(midnightTimer);
      events.abort();
    },
  };
}
