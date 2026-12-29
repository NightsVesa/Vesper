import { readFileSync } from "node:fs";

const BUNDLE_FILES = ["writer.js", "composer-strip-core.js", "composer-strip.js"];
const BINDING = "__snWrite";

function loadBundle(baseUrl) {
  return BUNDLE_FILES.map(file => readFileSync(new URL(file, baseUrl), "utf8")).join("\n");
}

function connect({ page, baseUrl, worldName, validateFrameUrl, readyExpression, getState, write, history }) {
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  const pending = new Map();
  let seq = 0, contextId, lastSyncToken, installed = false, closing = false;

  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("CDP timeout")), 2500);
    socket.onopen = () => { clearTimeout(timer); resolve(); };
    socket.onerror = () => { clearTimeout(timer); reject(Error("CDP offline")); };
  });

  function command(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      if (socket.readyState !== WebSocket.OPEN) return reject(Error("CDP closed"));
      const timeout = setTimeout(() => { pending.delete(id); reject(Error("CDP timeout")); }, 3000);
      pending.set(id, msg => {
        clearTimeout(timeout);
        if (msg.error) reject(Error(method));
        else resolve(msg.result);
      });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async function evaluate(expression) {
    const result = await command("Runtime.evaluate", { expression, contextId, returnByValue: true });
    if (result.exceptionDetails) throw Error("composer script");
    return result.result.value;
  }

  socket.onclose = () => {
    for (const finish of pending.values()) finish({ error: true });
    pending.clear();
  };

  socket.onmessage = ({ data }) => {
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (msg.id) {
      pending.get(msg.id)?.(msg);
      pending.delete(msg.id);
      return;
    }
    const p = msg.params;
    if (msg.method !== "Runtime.bindingCalled" || p?.name !== BINDING ||
        p.executionContextId !== contextId || typeof p.payload !== "string") return;
    let body;
    try { body = JSON.parse(p.payload); } catch { return; }
    if (!body || typeof body !== "object") return;

    if (body.action === "refresh" && !closing) {
      try {
        const state = getState();
        if (state) {
          lastSyncToken = state.syncToken;
          void evaluate("globalThis.__snStrip?.pulse(" + JSON.stringify(state) + ")").catch(() => {});
        }
      } catch { /* The next heartbeat retries state synchronization. */ }
      return;
    }
    if (!Number.isSafeInteger(body.key)) return;
    if (body.action === "history") {
      const result = history(body);
      void evaluate("globalThis.__snStrip?.reply(" + body.key + "," + JSON.stringify(result) + ")").catch(() => {});
      return;
    }
    if (!["append", "chapter", "draft", "replace"].includes(body.action)) return;
    // The page has no access to the Sidecar token, filesystem path, or settings API.
    const response = write(body.action, body);
    const { ok, version, syncToken, fileRevision, stats, conflict, warning } = response;
    if (ok && syncToken) lastSyncToken = syncToken;
    const reply = {
      ok, version, syncToken, fileRevision, conflict, warning,
      stats: stats && {
        lastTail: stats.lastTail,
        totalChars: stats.totalChars,
        todayChars: stats.todayChars,
      },
    };
    void evaluate("globalThis.__snStrip?.reply(" + body.key + "," + JSON.stringify(reply) + ")").catch(() => {});
  };

  async function sync() {
    await ready;
    if (!contextId) {
      const { frameTree } = await command("Page.getFrameTree");
      if (!validateFrameUrl(frameTree.frame.url, page.url)) throw Error("page changed");
      const world = await command("Page.createIsolatedWorld", { frameId: frameTree.frame.id, worldName });
      contextId = world.executionContextId;
      await command("Runtime.addBinding", { name: BINDING, executionContextName: worldName });
    }
    if (!installed) {
      if (!await evaluate(readyExpression)) return false;
      const state = getState();
      const mounted = await evaluate("(()=>{globalThis.__snStrip?.dispose();\n" + loadBundle(baseUrl) +
        "\nreturn mountNovelStrip(globalThis." + BINDING + "," + JSON.stringify(state) + ")})()");
      lastSyncToken = state.syncToken;
      installed = true;
      return mounted;
    }
    const next = getState(lastSyncToken);
    const mounted = await evaluate("globalThis.__snStrip?.pulse(" + (next ? JSON.stringify(next) : "") + ")");
    if (next) lastSyncToken = next.syncToken;
    if (mounted == null) installed = false;
    return mounted;
  }

  async function close() {
    if (closing) return;
    closing = true;
    try {
      if (contextId && socket.readyState === WebSocket.OPEN) {
        if (installed) await evaluate("globalThis.__snStrip?.dispose()");
        await command("Runtime.removeBinding", { name: BINDING });
      }
    } catch { /* A replaced renderer has already discarded its isolated world. */ }
    finally { socket.close(); }
  }

  return { sync, close };
}

export function createHostBridgeCore({
  baseUrl,
  worldName,
  findPages,
  validateFrameUrl,
  readyExpression,
  offlineStatus,
  formatStatus,
  getState,
  write,
  history,
}) {
  const sessions = new Map();
  let enabled = false, timer, running = false, status = "已关闭";

  async function disconnect() {
    const open = [...sessions.values()];
    sessions.clear();
    await Promise.all(open.map(s => s.close()));
  }

  async function tick() {
    if (running || !enabled) return;
    running = true;
    try {
      const pages = await findPages();
      if (!enabled) return;
      for (const [url, session] of sessions) {
        if (!pages.some(p => p.webSocketDebuggerUrl === url)) {
          sessions.delete(url);
          await session.close();
        }
      }
      let count = 0, failed = false, legacyBusy = false;
      await Promise.all(pages.map(async page => {
        if (!enabled) return;
        const url = page.webSocketDebuggerUrl;
        try {
          if (!sessions.has(url)) {
            sessions.set(url, connect({
              page, baseUrl, worldName, validateFrameUrl, readyExpression, getState, write, history,
            }));
          }
          const result = await sessions.get(url).sync();
          if (result === "legacy-busy") legacyBusy = true;
          else if (result) count++;
        } catch {
          failed = true;
          const session = sessions.get(url);
          sessions.delete(url);
          await session?.close();
        }
      }));
      status = formatStatus({ count, failed, legacyBusy });
    } catch {
      status = offlineStatus;
      await disconnect();
    } finally {
      running = false;
      if (enabled) timer = setTimeout(tick, 1800);
    }
  }

  return {
    status: () => enabled ? status : "已关闭",
    async setEnabled(value) {
      if (enabled === value) return;
      enabled = value;
      clearTimeout(timer);
      if (!enabled) return disconnect();
      status = "正在连接";
      void tick();
    },
  };
}
