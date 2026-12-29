function detectLightHostTheme() {
  for (const el of [document.body, document.documentElement]) {
    if (!el) continue;
    const bg = getComputedStyle(el).backgroundColor;
    const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(bg);
    if (!m) continue;
    const alpha = m[4] === undefined ? 1 : Number(m[4]);
    if (alpha < 0.1) continue;
    const lum = 0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3]);
    return lum > 140;
  }
  return Boolean(window.matchMedia?.("(prefers-color-scheme: light)")?.matches);
}

function stripStylesheet(light) {
  const palette = light
    ? {
        bg: "#f4f5f6",
        border: "#dadde0",
        fg: "#767b81",
        text: "#62676d",
        caret: "#74797f",
        selBg: "rgba(110,116,122,.18)",
        selFg: "#4a4f55",
        placeholder: "#9ca1a7",
        count: "#7b8086",
      }
    : {
        bg: "#151719",
        border: "#2a2f32",
        fg: "#686d72",
        text: "#7a7e82",
        caret: "#686c70",
        selBg: "rgba(128,134,140,.22)",
        selFg: "#909498",
        placeholder: "#52565a",
        count: "#747a80",
      };
  return [
    `*{box-sizing:border-box}body{margin:0;display:flex;align-items:center;gap:8px;padding:0 9px;height:22px;background:${palette.bg};color:${palette.fg};font:11px/20px Consolas,'Microsoft YaHei UI',monospace;border:1px solid ${palette.border};border-radius:5px;overflow:hidden}`,
    "span{user-select:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:24%}",
    "button{flex:none;cursor:pointer;color:inherit;font:inherit;line-height:18px;border:0;border-radius:3px;background:none;padding:0 4px}button:hover{background:rgba(128,134,140,.16)}",
    `input{flex:1;min-width:0;background:none;color:${palette.text};caret-color:${palette.caret};font:inherit;font-size:13px;border:0;padding:0;outline:0;height:20px}`,
    `input::selection{background:${palette.selBg};color:${palette.selFg}}`,
    `input::placeholder{color:${palette.placeholder}}span:last-child{color:${palette.count};font-variant-numeric:tabular-nums;max-width:36%;cursor:help}`,
    "@media(max-width:420px){body{gap:4px;padding:0 5px}span:last-child{font-size:10px}}",
    "@media(max-width:300px){span:last-child{display:none}}",
    "body[data-error] span:first-child{max-width:65%}body[data-error] span:last-child{display:none}",
  ].join("");
}

function mountNovelStripCore(send, initial, host) {
  const root = document.createElement("div");
  root.id = host.id;
  root.style.cssText = "all:initial;position:fixed;display:none;height:22px;z-index:10;cursor:text;box-sizing:border-box;contain:layout style;-webkit-app-region:no-drag";
  const shadow = root.attachShadow({ mode: "closed" });
  const frame = document.createElement("iframe");
  frame.title = "worker";
  frame.tabIndex = -1;
  frame.style.cssText = "display:block;width:100%;height:100%;border:0;visibility:hidden;color-scheme:normal";
  shadow.append(frame);
  document.body.append(root);
  const doc = frame.contentDocument;
  const style = doc.createElement("style");
  let isLight = detectLightHostTheme();
  style.textContent = stripStylesheet(isLight);
  doc.head.append(style);
  const tag = doc.createElement("span"), count = doc.createElement("span");
  const input = doc.createElement("input");
  input.autocomplete = "off";
  input.spellcheck = false;
  input.setAttribute("aria-label", "worker");
  const chapterButton = doc.createElement("button");
  chapterButton.tabIndex = -1;
  tag.setAttribute("role", "status");
  doc.body.append(tag, input, chapterButton, count);

  const requests = new Map();
  let seq = 0, disposed = false, state = initial, flashTimer, lease, raf, mutationTimer;
  let lastStyle = { left: "", top: "", width: "", display: "none", guide: "" };

  function syncTheme() {
    const nextLight = detectLightHostTheme();
    if (nextLight !== isLight) {
      isLight = nextLight;
      style.textContent = stripStylesheet(isLight);
      applyGuide();
    }
  }

  function applyGuide() {
    const guide = state.config.showGuide
      ? (isLight
          ? "linear-gradient(90deg,transparent,rgba(120,126,132,.36) 8% 92%,transparent) center / 100% 1px no-repeat"
          : "linear-gradient(90deg,transparent,rgba(128,134,140,.42) 8% 92%,transparent) center / 100% 1px no-repeat")
      : "transparent";
    if (lastStyle.guide !== guide) {
      root.style.background = guide;
      lastStyle.guide = guide;
    }
  }

  function setBox(display, left, top, width) {
    if (display === "none") {
      if (lastStyle.display !== "none") {
        root.style.display = "none";
        lastStyle.display = "none";
      }
      return;
    }
    if (lastStyle.left !== left) { root.style.left = left; lastStyle.left = left; }
    if (lastStyle.top !== top) { root.style.top = top; lastStyle.top = top; }
    if (lastStyle.width !== width) { root.style.width = width; lastStyle.width = width; }
    if (lastStyle.display !== display) { root.style.display = display; lastStyle.display = display; }
  }

  function request(action, body) {
    return new Promise((resolve, reject) => {
      const key = ++seq;
      const timer = setTimeout(() => {
        requests.delete(key);
        reject(new Error("timeout"));
      }, 4000);
      requests.set(key, result => { clearTimeout(timer); resolve(result); });
      send(JSON.stringify({ key, action, ...body }));
    });
  }

  function render(next) {
    if (next) state = { ...state, ...next };
    if (!flashTimer) tag.textContent = writer.label || state.config.logPrefix;
    applyGuide();
    input.placeholder = writer.creatingChapter ? "章名（可留空）" :
      state.stats.lastTail ? "续写 · " + state.stats.lastTail : "worker ready";
    renderCharCount(count, state.stats, writer.draft);
  }

  function showStatus(text, error) {
    clearTimeout(flashTimer);
    doc.body.toggleAttribute("data-error", !!error);
    tag.textContent = text;
    tag.style.color = error ? (isLight ? "#c25547" : "#ffae98") : (isLight ? "#2f7d57" : "#92cdae");
    flashTimer = setTimeout(() => {
      doc.body.removeAttribute("data-error");
      tag.style.color = "";
      tag.textContent = writer.label || state.config.logPrefix;
      flashTimer = 0;
    }, error ? 5000 : 750);
  }

  function releaseFrame() {
    if (!root.dataset.active && shadow.activeElement === frame) frame.blur();
  }

  const writer = createNovelWriter({
    zone: root,
    input,
    chapterButton,
    request,
    render,
    showStatus,
    refresh() { send(JSON.stringify({ action: "refresh" })); },
    activeChanged(active, escape) {
      frame.style.visibility = active ? "visible" : "hidden";
      if (active) return;
      // Keep Escape's keyup in the iframe after blurring the input on keydown.
      if (escape) {
        doc.addEventListener("keyup", releaseFrame, { once: true });
        setTimeout(releaseFrame, 800);
      } else releaseFrame();
    },
  });
  writer.accept(initial);

  let anchor = null;
  let pendingRescan = true;
  const observer = new ResizeObserver(() => schedule(false));

  function position(forceRescan = false) {
    raf = 0;
    if (disposed) return false;
    const rescan = forceRescan || pendingRescan || !anchor || !anchor.isConnected;
    pendingRescan = false;
    const card = rescan ? host.findAnchor() : anchor;
    if (anchor !== card) {
      writer.hide();
      observer.disconnect();
      anchor = card;
      if (card) observer.observe(card);
    }
    if (host.beforePosition) {
      const override = host.beforePosition(card, { hide: () => { writer.hide(); setBox("none"); } });
      if (override !== undefined) return override;
    }
    const r = card?.getBoundingClientRect();
    if (!r || !host.checkBounds(r)) {
      writer.hide();
      setBox("none");
      return false;
    }
    setBox("block", r.left + "px", (r.bottom + 1) + "px", r.width + "px");
    return true;
  }

  function schedule(rescan = false) {
    if (rescan) pendingRescan = true;
    if (!raf) raf = requestAnimationFrame(() => position(false));
  }

  const changes = new MutationObserver(() => {
    if (!anchor || !anchor.isConnected) {
      schedule(true);
      return;
    }
    // Throttle DOM rescans while mounted so AI token streaming does not trigger 60fps queries.
    if (!mutationTimer) {
      mutationTimer = setTimeout(() => {
        mutationTimer = 0;
        schedule(true);
      }, 200);
    }
  });
  changes.observe(document.body, { childList: true, subtree: true });
  const onResize = () => schedule(false);
  window.addEventListener("resize", onResize);
  window.addEventListener("scroll", onResize, true);

  function dispose() {
    disposed = true;
    clearTimeout(lease);
    clearTimeout(flashTimer);
    clearTimeout(mutationTimer);
    cancelAnimationFrame(raf);
    observer.disconnect();
    changes.disconnect();
    window.removeEventListener("resize", onResize);
    window.removeEventListener("scroll", onResize, true);
    writer.dispose();
    root.remove();
    host.onDispose?.();
    delete globalThis.__snStrip;
  }

  function pulse(next) {
    clearTimeout(lease);
    // The plugin process may exit without delivering a shutdown signal.
    lease = setTimeout(dispose, 12000);
    if (!root.isConnected) { dispose(); return null; }
    syncTheme();
    if (next) writer.accept(next);
    return position(true);
  }

  globalThis.__snStrip = {
    pulse,
    dispose,
    reply(key, result) {
      requests.get(key)?.(result);
      requests.delete(key);
    },
  };
  return pulse();
}
