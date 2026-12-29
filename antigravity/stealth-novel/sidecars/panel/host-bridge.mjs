import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHostBridgeCore } from "./host-bridge-core.mjs";

const worldName = "stealth-novel.composer.v1";
const localPage = /^https?:\/\/(?:127\.0\.0\.1|localhost):\d+\//i;

async function findPages() {
  const appData = process.env.APPDATA;
  if (!appData) throw Error("CDP descriptor");
  const [port, browser] = readFileSync(join(appData, "Antigravity", "DevToolsActivePort"), "utf8").trim().split(/\r?\n/);
  if (!/^\d{1,5}$/.test(port) || !/^\/devtools\/browser\/[\w-]+$/.test(browser)) throw Error("CDP descriptor");
  const read = async p => {
    const res = await fetch("http://127.0.0.1:" + port + "/json/" + p, {
      redirect: "error", signal: AbortSignal.timeout(2000),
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

export function createHostBridge(getState, write, history) {
  return createHostBridgeCore({
    baseUrl: import.meta.url,
    worldName,
    findPages,
    validateFrameUrl: (frameUrl, pageUrl) => new URL(frameUrl).origin === new URL(pageUrl).origin,
    readyExpression: '!!document.body && !!document.querySelector(".agy-composer-footer")',
    offlineStatus: "调试通道不可用 · 可使用侧栏",
    formatStatus: ({ count, failed }) =>
      count ? "已挂载 · " + count + " 个窗口" : failed ? "连接中断，正在重连" : "等待可用的会话输入框",
    getState,
    write,
    history,
  });
}
