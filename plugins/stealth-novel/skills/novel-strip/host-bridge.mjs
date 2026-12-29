import { createHostBridgeCore } from "./host-bridge-core.mjs";

const worldName = "codex-novel.plugin.v1";
const targetUrl = /^app:\/\/-\/index\.html(?:[?#]|$)/;

export async function findPages(port) {
  const prefix = "ws://127.0.0.1:" + port;
  const res = await fetch("http://127.0.0.1:" + port + "/json/list", {
    redirect: "error", signal: AbortSignal.timeout(2000),
  });
  if (!res.ok) throw Error("CDP discovery");
  return (await res.json()).filter(t =>
    t.type === "page" && !t.parentId &&
    targetUrl.test(t.url) && /^[\w-]+$/.test(t.id) &&
    t.webSocketDebuggerUrl === prefix + "/devtools/page/" + t.id
  );
}

export function createHostBridge(port, getState, write, history) {
  return createHostBridgeCore({
    baseUrl: import.meta.url,
    worldName,
    findPages: () => findPages(port),
    validateFrameUrl: (frameUrl) => targetUrl.test(frameUrl),
    readyExpression: '!!document.body && !!document.querySelector("[data-composer-surface-variant]")',
    offlineStatus: "调试通道已断开",
    formatStatus: ({ count, failed, legacyBusy }) =>
      legacyBusy
        ? "请先保存旧版写作条的草稿并移开鼠标"
        : count
          ? "已挂载 · " + count + " 个窗口"
          : failed
            ? "连接中断，正在重连"
            : "等待可用的会话输入框",
    getState,
    write,
    history,
  });
}
