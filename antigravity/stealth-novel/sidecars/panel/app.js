(() => {
  "use strict";

  const statusDot = document.getElementById("statusDot");
  const statusBadge = document.getElementById("statusBadge");
  const peekToggle = document.getElementById("peekToggle");
  const openFileBtn = document.getElementById("openFileBtn");
  const settingsBtn = document.getElementById("settingsBtn");
  const settingsDrawer = document.getElementById("settingsDrawer");

  const txtPathInput = document.getElementById("txtPathInput");
  const savePathBtn = document.getElementById("savePathBtn");
  const prefixInput = document.getElementById("prefixInput");
  const savePrefixBtn = document.getElementById("savePrefixBtn");
  const guideCheck = document.getElementById("guideCheck");
  const indentCheck = document.getElementById("indentCheck");
  const codexRow = document.getElementById("codexRow");
  const codexOverlayCheck = document.getElementById("codexOverlayCheck");

  const fakeLogFeed = document.getElementById("fakeLogFeed");
  const peekFeed = document.getElementById("peekFeed");

  const stealthZone = document.getElementById("stealthZone");
  const stealthPrefix = document.getElementById("stealthPrefix");
  const novelInput = document.getElementById("novelInput");
  const saveFlash = document.getElementById("saveFlash");
  const charCount = document.getElementById("charCount");
  const fileLinkBtn = document.getElementById("fileLinkBtn");

  let state = {
    config: {
      txtPath: "",
      logPrefix: "[ag:idle]",
      autoIndent: false,
      showGuide: false,
      stripHeight: 36,
      codexOverlayEnabled: false,
    },
    stats: {
      filePath: "",
      fileName: "codex-novel.txt",
      totalChars: 0,
      paragraphCount: 0,
      lastTail: "",
      recentLines: [],
    },
    draft: "",
    codexOverlay: { available: false, running: false },
  };

  let isActive = false;
  let flashTimer = 0;
  const composerCheck = document.getElementById("composerCheck");
  const bridgeStatus = document.getElementById("bridgeStatus");

  function nowTime() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

  function countNonWhitespace(text) {
    return Array.from(text.replace(/[\s\x00-\x1f]/gu, "")).length;
  }

  async function api(path, method = "GET", body) {
    const fetcher =
      window.sidecar && typeof window.sidecar.fetch === "function"
        ? window.sidecar.fetch
        : fetch;
    const res = await fetcher(path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  function renderFakeLogs() {
    const total = (state.stats?.totalChars || 0) + countNonWhitespace(novelInput.value);
    const segs = state.stats?.paragraphCount || 0;
    const rows = [
      ["runtime", `sidecar attached · channel loopback ok`],
      ["storage", `sink=${state.stats?.fileName || "codex-novel.txt"} · utf8-flush`],
      ["metrics", `buffered_segments=${segs} · bytes_est=${total.toLocaleString()}c`],
      ["watcher", `hover_zone=bottom(${state.config.stripHeight}px) · instant_hide=0ms`],
    ];
    if (state.codexOverlay?.running) {
      rows.push(["bridge", "codex-desktop companion active"]);
    }

    fakeLogFeed.textContent = "";
    for (const [tag, msg] of rows) {
      const div = document.createElement("div");
      div.className = "log-line";
      const ts = document.createElement("span");
      ts.className = "ts";
      ts.textContent = `[${nowTime()}]`;
      const tg = document.createElement("span");
      tg.className = "tag";
      tg.textContent = `${tag}:`;
      const tx = document.createTextNode(msg);
      div.append(ts, tg, tx);
      fakeLogFeed.appendChild(div);
    }
  }

  function renderPeekLines() {
    peekFeed.textContent = "";
    const lines = state.stats?.recentLines || [];
    if (!lines.length && !novelInput.value.trim()) {
      const empty = document.createElement("div");
      empty.className = "peek-empty";
      empty.textContent = "暂无已写入段落，鼠标移入底部长条区域即可开始写。";
      peekFeed.appendChild(empty);
      return;
    }
    for (const line of lines) {
      const p = document.createElement("div");
      p.className = "peek-line";
      p.textContent = line;
      peekFeed.appendChild(p);
    }
    if (novelInput.value.trim()) {
      const p = document.createElement("div");
      p.className = "peek-line";
      p.textContent = `${novelInput.value}（未回车）`;
      peekFeed.appendChild(p);
    }
  }

  function renderAll() {
    const cfg = state.config;
    const st = state.stats;

    stealthZone.style.setProperty("--sn-strip-height", `${cfg.stripHeight || 36}px`);
    stealthZone.dataset.guide = cfg.showGuide ? "true" : "false";

    if (!stealthPrefix.classList.contains("sync") && !stealthPrefix.classList.contains("err")) {
      stealthPrefix.textContent = cfg.logPrefix || "[ag:idle]";
    }

    const total = (st.totalChars || 0) + countNonWhitespace(novelInput.value);
    charCount.textContent = `${total.toLocaleString()}c`;
    fileLinkBtn.textContent = st.fileName || "codex-novel.txt";
    fileLinkBtn.title = st.filePath ? `点击打开：${st.filePath}` : "点击打开本地 txt";

    novelInput.placeholder = st.lastTail
      ? `续写: ${st.lastTail}`
      : "worker ready · 输入正文，Enter 自动写入 txt";

    // Settings inputs (don't clobber while user is actively editing settings)
    if (document.activeElement !== txtPathInput) {
      txtPathInput.value = cfg.txtPath || "";
    }
    if (document.activeElement !== prefixInput) {
      prefixInput.value = cfg.logPrefix || "[ag:idle]";
    }
    composerCheck.checked = !!cfg.composerEnabled;
    bridgeStatus.textContent = state.bridge || "正在检查连接";
    guideCheck.checked = Boolean(cfg.showGuide);
    indentCheck.checked = Boolean(cfg.autoIndent);
    codexOverlayCheck.checked = Boolean(cfg.codexOverlayEnabled);
    codexRow.classList.toggle("hidden", !state.codexOverlay?.available);

    renderFakeLogs();
    renderPeekLines();
  }

  function triggerFlash(text, isErr = false) {
    clearTimeout(flashTimer);
    stealthPrefix.textContent = isErr ? "[ag:err]" : "[ag:sync]";
    stealthPrefix.classList.toggle("err", isErr);
    stealthPrefix.classList.toggle("sync", !isErr);
    saveFlash.textContent = text;
    saveFlash.classList.toggle("err", isErr);
    saveFlash.classList.add("show");
    statusBadge.textContent = isErr ? "err" : "sync";
    statusBadge.classList.toggle("sync", !isErr);

    flashTimer = setTimeout(() => {
      stealthPrefix.classList.remove("sync", "err");
      stealthPrefix.textContent = state.config.logPrefix || "[ag:idle]";
      saveFlash.classList.remove("show", "err");
      statusBadge.textContent = isActive ? "writing" : "idle";
      statusBadge.classList.remove("sync");
    }, isErr ? 1800 : 750);
  }

  const writer = createNovelWriter({
    zone: stealthZone,
    input: novelInput,
    refresh: () => void refresh(true),
    request: (action, body) => api("/api/" + action, "POST", body),
    render(next) {
      if (next) state = { ...state, ...next };
      renderAll();
    },
    showStatus: triggerFlash,
    activeChanged(active) {
      isActive = active;
      statusDot.classList.toggle("active", active);
      statusBadge.textContent = active ? "writing" : "idle";
    }
  });

  async function updateConfig(patch) {
    try {
      const next = await api("/api/config", "POST", patch);
      writer.accept(next);
      triggerFlash("cfg ok", false);
    } catch {
      triggerFlash("cfg err", true);
    }
  }

  window.addEventListener("blur", () => setPeekVisible(false));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) setPeekVisible(false);
    else void refresh();
  });

  // Hover 'tail' button to briefly peek recent paragraphs; leave to restore fake telemetry logs immediately
  function setPeekVisible(show) {
    peekFeed.classList.toggle("hidden", !show);
    fakeLogFeed.classList.toggle("hidden", show);
    peekToggle.classList.toggle("on", show);
  }
  peekToggle.addEventListener("mouseenter", () => {
    renderPeekLines();
    setPeekVisible(true);
  });
  peekToggle.addEventListener("mouseleave", () => setPeekVisible(false));

  // Open local txt file
  const openTxt = () => {
    void api("/api/open-file", "POST").catch(() => triggerFlash("open err", true));
  };
  openFileBtn.addEventListener("click", openTxt);
  fileLinkBtn.addEventListener("click", openTxt);

  // Settings controls
  settingsBtn.addEventListener("click", () => {
    const open = settingsDrawer.classList.toggle("hidden") === false;
    settingsBtn.classList.toggle("on", open);
  });
  savePathBtn.addEventListener("click", () => {
    void updateConfig({ txtPath: txtPathInput.value.trim() });
  });
  savePrefixBtn.addEventListener("click", () => {
    void updateConfig({ logPrefix: prefixInput.value.trim() });
  });
  composerCheck.addEventListener("change", () => {
    void updateConfig({ composerEnabled: composerCheck.checked });
  });
  guideCheck.addEventListener("change", () => {
    void updateConfig({ showGuide: guideCheck.checked });
  });
  indentCheck.addEventListener("change", () => {
    void updateConfig({ autoIndent: indentCheck.checked });
  });
  codexOverlayCheck.addEventListener("change", () => {
    void updateConfig({ codexOverlayEnabled: codexOverlayCheck.checked });
  });

  let refreshing = false;
  async function refresh(force = false) {
    if (refreshing || document.hidden) return;
    refreshing = true;
    try {
      const status = !force && state.version && await api("/api/status");
      if (!status || status.version !== state.version) {
        writer.accept(await api("/api/state"));
      } else {
        state.bridge = status.bridge;
        bridgeStatus.textContent = status.bridge;
      }
    } catch {
      bridgeStatus.textContent = "连接中断，正在重试";
    } finally {
      refreshing = false;
    }
  }
  void refresh();
  setInterval(refresh, 1800);
})();
