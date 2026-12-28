import { readFileSync } from "node:fs";
import { join } from "node:path";

function loadBundle() {
  return ["writer.js", "composer-strip.js"]
    .map(file => readFileSync(new URL(file, import.meta.url), "utf8")).join("\n");
}
const worldName = "stealth-novel.composer.v1";
const binding = "__snWrite";
const localPage = /^https?:\/\/(?:127\.0\.0\.1|localhost):\d+\//i;

async function findPages() {
  const [port, browser] = readFileSync(join(process.env.APPDATA, "Antigravity", "DevToolsActivePort"), "utf8").trim().split(/\r?\n/);
  if (!/^\d{1,5}$/.test(port) || !/^\/devtools\/browser\/[\w-]+$/.test(browser)) throw Error("CDP descriptor");
  const read = async path => {
    const res = await fetch("http://127.0.0.1:" + port + "/json/" + path, {
      redirect: "error", signal: AbortSignal.timeout(2000)
    });
    if (!res.ok) throw Error("CDP discovery");
    return res.json();
  };
  const prefix = "ws://127.0.0.1:" + port;
  if ((await read("version")).webSocketDebuggerUrl !== prefix + browser) throw Error("CDP changed");
  return (await read("list")).filter(t =>
    t.type === "page" && !t.parentId && localPage.test(t.url) &&
    /\bAntigravity\b/i.test(t.title) && /^[\w-]+$/.test(t.id) &&
    t.webSocketDebuggerUrl === prefix + "/devtools/page/" + t.id
  );
}

function connect(page, getState, write) {
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  const pending = new Map();
  let seq = 0, contextId, lastVersion, installed = false, closing = false;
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
    const msg = JSON.parse(data);
    if (msg.id) {
      pending.get(msg.id)?.(msg);
      pending.delete(msg.id);
      return;
    }
    const p = msg.params;
    if (msg.method !== "Runtime.bindingCalled" || p.name !== binding ||
        p.executionContextId !== contextId || typeof p.payload !== "string") return;
    let body;
    try { body = JSON.parse(p.payload); } catch { return; }
    if (body?.action === "refresh" && !closing) {
      try {
        const state = getState();
        void evaluate("globalThis.__snStrip?.pulse(" + JSON.stringify(state) + ")").catch(() => {});
      } catch { /* The next heartbeat retries state synchronization. */ }
      return;
    }
    if (!Number.isSafeInteger(body?.key) || !["append", "draft"].includes(body.action)) return;
    // The page has no access to the Sidecar token, filesystem path or settings API.
    const response = write(body.action, body);
    const { ok, version, stats, conflict, warning } = response;
    const reply = { ok, version, conflict, warning, stats: stats && {
      lastTail: stats.lastTail, totalChars: stats.totalChars
    }};
    void evaluate("globalThis.__snStrip?.reply(" + body.key + "," + JSON.stringify(reply) + ")").catch(() => {});
  };
  async function sync() {
    await ready;
    if (!contextId) {
      const { frameTree } = await command("Page.getFrameTree");
      if (new URL(frameTree.frame.url).origin !== new URL(page.url).origin) throw Error("page changed");
      const world = await command("Page.createIsolatedWorld", { frameId: frameTree.frame.id, worldName });
      contextId = world.executionContextId;
      await command("Runtime.addBinding", { name: binding, executionContextName: worldName });
    }
    if (!installed) {
      if (!await evaluate('!!document.body && !!document.querySelector(".agy-composer-footer")')) return false;
      const state = getState();
      const mounted = await evaluate("(()=>{globalThis.__snStrip?.dispose();\n" + loadBundle() +
        "\nreturn mountNovelStrip(globalThis." + binding + "," + JSON.stringify(state) + ")})()");
      lastVersion = state.version;
      installed = true;
      return mounted;
    }
    const next = getState(lastVersion);
    const mounted = await evaluate("globalThis.__snStrip?.pulse(" + (next ? JSON.stringify(next) : "") + ")");
    if (next) lastVersion = next.version;
    if (mounted == null) installed = false;
    return mounted;
  }
  async function close() {
    if (closing) return;
    closing = true;
    try {
      if (contextId && socket.readyState === WebSocket.OPEN) {
        if (installed) await evaluate("globalThis.__snStrip?.dispose()");
        await command("Runtime.removeBinding", { name: binding });
      }
    } catch { /* A replaced renderer has already discarded its isolated world. */ }
    finally { socket.close(); }
  }
  return { sync, close };
}

export function createHostBridge(getState, write) {
  const sessions = new Map();
  let enabled = false, timer, running = false, status = "已关闭";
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
      let count = 0, failed = false;
      await Promise.all(pages.map(async page => {
        if (!enabled) return;
        const url = page.webSocketDebuggerUrl;
        try {
          if (!sessions.has(url)) sessions.set(url, connect(page, getState, write));
          if (await sessions.get(url).sync()) count++;
        } catch {
          failed = true;
          const session = sessions.get(url);
          sessions.delete(url);
          await session?.close();
        }
      }));
      status = count ? "已挂载 · " + count + " 个窗口" : failed ? "连接中断，正在重连" : "等待可用的会话输入框";
    } catch {
      status = "调试通道不可用 · 可使用侧栏";
      await disconnect();
    } finally {
      running = false;
      if (enabled) timer = setTimeout(tick, 1800);
    }
  }
  async function disconnect() {
    const open = [...sessions.values()];
    sessions.clear();
    await Promise.all(open.map(s => s.close()));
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
    }
  };
}
