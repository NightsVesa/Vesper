function mountNovelStrip(send, initial) {
  const id = "codex-novel-plugin-strip";
  const root = document.createElement("div");
  root.id = id;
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
  style.textContent = [
    "*{box-sizing:border-box}body{margin:0;display:flex;align-items:center;gap:8px;padding:0 9px;height:22px;background:#151719;color:#686d72;font:11px/20px Consolas,'Microsoft YaHei UI',monospace;border:1px solid #2a2f32;border-radius:5px;overflow:hidden}",
    "span{user-select:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:32%}",
    "input{flex:1;min-width:0;background:none;color:#7a7e82;caret-color:#686c70;font:inherit;font-size:13px;border:0;padding:0;outline:0;height:20px}",
    "input::selection{background:rgba(128,134,140,.22);color:#909498}",
    "input::placeholder{color:#52565a}span:last-child{color:#64696e;font-variant-numeric:tabular-nums}"
  ].join("");
  doc.head.append(style);
  const tag = doc.createElement("span"), count = doc.createElement("span");
  const input = doc.createElement("input");
  input.autocomplete = "off";
  input.spellcheck = false;
  input.setAttribute("aria-label", "worker");
  doc.body.append(tag, input, count);

  const requests = new Map();
  let seq = 0, disposed = false, state = initial, flashTimer, lease, raf;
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
    if (!flashTimer) tag.textContent = state.config.logPrefix;
    root.style.background = state.config.showGuide
      ? "linear-gradient(90deg,transparent,rgba(128,134,140,.42) 8% 92%,transparent) center / 100% 1px no-repeat"
      : "transparent";
    input.placeholder = state.stats.lastTail ? "续写 · " + state.stats.lastTail : "worker ready";
    count.textContent = (state.stats.totalChars + Array.from(input.value.replace(/[\s\x00-\x1f]/gu, "")).length).toLocaleString() + "c";
  }
  function showStatus(text, error) {
    clearTimeout(flashTimer);
    tag.textContent = text;
    tag.style.color = error ? "#ffae98" : "#92cdae";
    flashTimer = setTimeout(() => {
      tag.style.color = "";
      tag.textContent = state.config.logPrefix;
      flashTimer = 0;
    }, error ? 5000 : 750);
  }
  function releaseFrame() {
    if (!root.dataset.active && shadow.activeElement === frame) frame.blur();
  }
  const writer = createNovelWriter({
    zone: root, input, request, render, showStatus,
    refresh() { send(JSON.stringify({ action: "refresh" })); },
    activeChanged(active, escape) {
      frame.style.visibility = active ? "visible" : "hidden";
      if (active) return;
      // Keep Escape's keyup in the iframe after blurring the input on keydown.
      if (escape) {
        doc.addEventListener("keyup", releaseFrame, { once: true });
        setTimeout(releaseFrame, 800);
      } else releaseFrame();
    }
  });
  writer.accept(initial);

  // Keep a minimal steady spacer (12px) so the 22px strip always fits below the composer without oscillating.
  const spacer = document.createElement("div");
  spacer.id = "codex-novel-plugin-space";
  spacer.style.cssText = "width:100%;height:12px;margin:0;flex:none;pointer-events:none";
  const legacyStyle = document.createElement("style");
  legacyStyle.textContent = "#codex-direct-novel-zone{display:none!important}";
  let anchor;
  const observer = new ResizeObserver(schedule);
  function position() {
    raf = 0;
    if (disposed) return false;
    const cards = Array.from(document.querySelectorAll("[data-composer-surface-variant]"))
      .filter(el => el.getBoundingClientRect().width > 160 &&
        el.querySelector('.ProseMirror[contenteditable="true"]') && !el.closest('[role="dialog"]'));
    const card = cards.length === 1 ? cards[0] : null;
    const old = document.getElementById("codex-direct-novel-zone");
    if (anchor !== card) {
      writer.hide();
      observer.disconnect();
      anchor = card;
      if (card) observer.observe(card);
    }
    if (!card || (old && !legacyStyle.isConnected &&
        (old.dataset.active || old.querySelector("input")?.value))) {
      writer.hide();
      root.style.display = "none";
      spacer.remove();
      legacyStyle.remove();
      return old && card ? "legacy-busy" : false;
    }
    if (old && !legacyStyle.isConnected) document.head.append(legacyStyle);
    const after = card.nextElementSibling === old && old ? old : card;
    if (after.nextElementSibling !== spacer) after.after(spacer);
    const r = card.getBoundingClientRect();
    if (r.width < 160 || r.bottom < 0 || r.bottom + 23 > innerHeight + 1 || r.left < 0 || r.right > innerWidth) {
      writer.hide();
      root.style.display = "none";
      return false;
    }
    root.style.left = r.left + "px";
    root.style.top = (r.bottom + 1) + "px";
    root.style.width = r.width + "px";
    root.style.display = "block";
    return true;
  }
  function schedule() {
    if (!raf) raf = requestAnimationFrame(position);
  }
  const changes = new MutationObserver(schedule);
  changes.observe(document.body, { childList: true, subtree: true });
  window.addEventListener("resize", schedule);
  window.addEventListener("scroll", schedule, true);
  function dispose() {
    disposed = true;
    clearTimeout(lease);
    clearTimeout(flashTimer);
    cancelAnimationFrame(raf);
    observer.disconnect();
    changes.disconnect();
    window.removeEventListener("resize", schedule);
    window.removeEventListener("scroll", schedule, true);
    writer.dispose();
    root.remove();
    spacer.remove();
    legacyStyle.remove();
    delete globalThis.__snStrip;
  }
  function pulse(next) {
    clearTimeout(lease);
    // The plugin process may exit without delivering a shutdown signal.
    lease = setTimeout(dispose, 12000);
    if (!root.isConnected) { dispose(); return null; }
    if (next) writer.accept(next);
    return position();
  }
  globalThis.__snStrip = {
    pulse, dispose,
    reply(key, result) {
      requests.get(key)?.(result);
      requests.delete(key);
    }
  };
  return pulse();
}
