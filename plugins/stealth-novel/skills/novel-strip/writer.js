// Shared by the side panel and the isolated composer frame.
function createNovelWriter({ zone, input, request, render, showStatus, activeChanged, refresh }) {
  const doc = input.ownerDocument;
  const win = doc.defaultView;
  const events = new AbortController();
  const opts = { signal: events.signal };
  let version, saved = "", active = false, composing = false;
  let suppressed = false, draftTimer, busy = false;
  const commits = [];
  let dirty = false, conflict = false, uncertain = false;

  function accept(state) {
    if (!state || !state.version) return;
    if (busy) return;
    if (!dirty) {
      version = state.version;
      saved = state.draft;
      if (input.value !== saved) input.value = saved;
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
      if (!res.ok) {
        conflict = !!res.conflict;
        throw new Error("Rejected");
      }
      version = res.version;
      saved = append ? "" : value;
      dirty = input.value !== saved;
      if (append) {
        render(res);
        showStatus(res.warning ? "已写入 · 请核对草稿" : "saved", !!res.warning);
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
      else if (!failed && !active) refresh?.();
    }
  }

  function activate() {
    if (active || suppressed || !version || document.hidden) return;
    active = true;
    zone.dataset.active = "true";
    activeChanged?.(true);
    input.focus({ preventScroll: true });
    input.setSelectionRange(input.value.length, input.value.length);
    refresh?.();
    if (conflict || uncertain) showStatus(uncertain ? "请核对文件" : "草稿冲突 · 请先复制", true);
  }

  function hide(block = false) {
    if (!active) return;
    active = false;
    suppressed = block;
    delete zone.dataset.active;
    input.blur();
    composing = false;
    activeChanged?.(false, block);
    if (dirty) void flush();
  }

  zone.addEventListener("mouseenter", activate, opts);
  zone.addEventListener("mouseleave", () => { suppressed = false; hide(); }, opts);
  input.addEventListener("blur", () => hide(), opts);
  win.addEventListener("blur", () => hide(), opts);
  document.addEventListener("visibilitychange", () => { if (document.hidden) hide(); }, opts);
  input.addEventListener("compositionstart", () => { composing = true; }, opts);
  input.addEventListener("compositionend", () => { composing = false; }, opts);
  input.addEventListener("input", () => {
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
      if (e.key === "Enter" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s")) {
        e.preventDefault();
        if (!e.repeat && input.value.trim()) void flush(true);
      }
    }, opts);
  }
  return {
    accept, hide,
    dispose() {
      hide();
      clearTimeout(draftTimer);
      events.abort();
    }
  };
}
