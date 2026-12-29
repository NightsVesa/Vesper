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
  const composerCheck = document.getElementById("composerCheck");
  const bridgeStatus = document.getElementById("bridgeStatus");
  const guideCheck = document.getElementById("guideCheck");
  const indentCheck = document.getElementById("indentCheck");
  const cfgFeedback = document.getElementById("cfgFeedback");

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
      showGuide: true,
      composerEnabled: true,
      stripHeight: 40,
    },
    stats: {
      filePath: "",
      fileName: "codex-novel.txt",
      totalChars: 0,
      todayChars: 0,
      paragraphCount: 0,
      lastTail: "",
      recentLines: [],
    },
    draft: "",
    syncToken: "",
  };

  let isActive = false;
  let flashTimer = 0;
  let cfgFeedbackTimer = 0;

  function nowTime() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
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
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || `HTTP ${res.status}`);
    }
    return data;
  }

  function renderFakeLogs(total) {
    const segs = state.stats?.paragraphCount || 0;
    const rows = [
      ["runtime", "sidecar attached · channel loopback ok"],
      ["storage", `sink=${state.stats?.fileName || "codex-novel.txt"} · utf8-flush`],
      ["metrics", `buffered_segments=${segs} · bytes_est=${total.toLocaleString()}c`],
      ["watcher", `hover_zone=bottom(${state.config.stripHeight}px) · instant_hide=0ms`],
    ];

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
    if (!lines.length && !writer.draft.trim()) {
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
    if (writer.draft.trim()) {
      const p = document.createElement("div");
      p.className = "peek-line";
      p.textContent = `${writer.draft}（未回车）`;
      peekFeed.appendChild(p);
    }
  }

  // Hot path: called on every keystroke or review step without rebuilding logs/settings DOM.
  function renderHot() {
    novelInput.placeholder = writer.creatingChapter ? "章名（可留空）" :
      state.stats.lastTail ? `续写 · ${state.stats.lastTail}` : "输入正文，Enter 保存";
    if (!stealthPrefix.classList.contains("sync") && !stealthPrefix.classList.contains("err")) {
      stealthPrefix.textContent = writer.label || state.config.logPrefix || "[ag:idle]";
    }
    return renderCharCount(charCount, state.stats, writer.draft);
  }

  function renderAll() {
    const cfg = state.config;
    const st = state.stats;

    stealthZone.style.setProperty("--sn-strip-height", `${cfg.stripHeight || 40}px`);
    stealthZone.dataset.guide = cfg.showGuide ? "true" : "false";

    const total = renderHot();
    fileLinkBtn.textContent = st.fileName || "codex-novel.txt";
    fileLinkBtn.title = st.filePath ? `点击打开：${st.filePath}` : "点击打开本地 txt";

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

    renderFakeLogs(total);
    if (!peekFeed.classList.contains("hidden")) {
      renderPeekLines();
    }
  }

  function showCfgFeedback(text, isErr = false) {
    clearTimeout(cfgFeedbackTimer);
    cfgFeedback.textContent = text;
    cfgFeedback.classList.toggle("err", isErr);
    cfgFeedback.classList.remove("hidden");
    cfgFeedbackTimer = setTimeout(() => {
      cfgFeedback.classList.add("hidden");
    }, isErr ? 4500 : 1800);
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
      stealthPrefix.textContent = writer.label || state.config.logPrefix || "[ag:idle]";
      saveFlash.classList.remove("show", "err");
      statusBadge.textContent = isActive ? "writing" : "idle";
      statusBadge.classList.remove("sync");
    }, isErr ? 1800 : 750);
  }

  const writer = createNovelWriter({
    zone: stealthZone,
    input: novelInput,
    chapterButton: document.getElementById("chapterButton"),
    refresh: () => void refresh(true),
    request: (action, body) => api("/api/" + action, "POST", body),
    render(next) {
      if (next) {
        state = { ...state, ...next };
        renderAll();
      } else {
        renderHot();
      }
    },
    showStatus: triggerFlash,
    activeChanged(active) {
      isActive = active;
      statusDot.classList.toggle("active", active);
      statusBadge.textContent = active ? "writing" : "idle";
    },
  });

  async function updateConfig(patch) {
    try {
      const next = await api("/api/config", "POST", patch);
      writer.accept(next);
      showCfgFeedback("设置已保存", false);
      triggerFlash("cfg ok", false);
    } catch (err) {
      showCfgFeedback(err?.message || "设置保存失败", true);
      triggerFlash("cfg err", true);
    }
  }

  window.addEventListener("blur", () => setPeekVisible(false));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) setPeekVisible(false);
    else void refresh(true);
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
    void api("/api/open-file", "POST").catch((err) => {
      showCfgFeedback(err?.message || "无法打开文件", true);
      triggerFlash("open err", true);
      statusBadge.textContent = "打开失败";
    });
  };
  openFileBtn.addEventListener("click", openTxt);
  fileLinkBtn.addEventListener("mousedown", e => e.preventDefault());
  fileLinkBtn.addEventListener("click", openTxt);

  // Settings controls
  settingsBtn.addEventListener("click", () => {
    const open = settingsDrawer.classList.toggle("hidden") === false;
    settingsBtn.classList.toggle("on", open);
  });
  const savePath = () => void updateConfig({ txtPath: txtPathInput.value.trim() });
  const savePrefix = () => void updateConfig({ logPrefix: prefixInput.value.trim() });
  savePathBtn.addEventListener("click", savePath);
  savePrefixBtn.addEventListener("click", savePrefix);
  txtPathInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      savePath();
    }
  });
  prefixInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      savePrefix();
    }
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

  let refreshing = false;
  async function refresh(force = false) {
    if (refreshing || document.hidden) return;
    refreshing = true;
    try {
      const status = !force && state.syncToken && await api("/api/status");
      if (!status || status.syncToken !== state.syncToken) {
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
  void refresh(true);
  setInterval(refresh, 1800);
})();
