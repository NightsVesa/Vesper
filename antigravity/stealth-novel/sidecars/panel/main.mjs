import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Response, SidecarApp } from "sidecar_sdk";
import { createHostBridge } from "./host-bridge.mjs";
import { createNovelState } from "./novel-state.mjs";
import {
  normalizeConfig,
  openTxtInEditor,
  saveConfig,
} from "./storage.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const NO_STORE = { "Cache-Control": "no-store, no-cache, must-revalidate" };

const novel = createNovelState();
const bridge = createHostBridge(novel.strip, novel.write, novel.history);

function parseBody(data) {
  if (!data) return {};
  if (typeof data === "string") {
    try {
      const parsed = JSON.parse(data);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  if (typeof data === "object" && !Array.isArray(data)) return data;
  return {};
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    contentType: "application/json; charset=utf-8",
    headers: NO_STORE,
  });
}

function buildStatePayload() {
  const snapshot = novel.snapshot();
  void bridge.setEnabled(snapshot.config.composerEnabled);
  return {
    ...snapshot,
    bridge: bridge.status(),
  };
}

async function readAsset(filename) {
  return readFile(join(__dirname, filename), "utf8");
}

const app = new SidecarApp();

app.page("/", async () => {
  return new Response(await readAsset("index.html"), {
    contentType: "text/html; charset=utf-8",
    headers: NO_STORE,
  });
});

app.page("/styles.css", async () => {
  return new Response(await readAsset("styles.css"), {
    contentType: "text/css; charset=utf-8",
    headers: NO_STORE,
  });
});

app.page("/app.js", async () => {
  return new Response((await readAsset("writer.js")) + "\n;" + (await readAsset("app.js")), {
    contentType: "application/javascript; charset=utf-8",
    headers: NO_STORE,
  });
});

app.api(
  "/api/state",
  async () => {
    try {
      return jsonResponse(buildStatePayload());
    } catch (err) {
      return jsonResponse({ error: String(err?.message || err) }, 500);
    }
  },
  "GET"
);

app.api(
  "/api/status",
  () => {
    try {
      return jsonResponse({
        bridge: bridge.status(),
        version: novel.version,
        syncToken: novel.syncToken,
      });
    } catch (err) {
      return jsonResponse({ error: String(err?.message || err) }, 500);
    }
  },
  "GET"
);

app.api(
  "/api/history",
  (data) => {
    try {
      return jsonResponse(novel.history(parseBody(data)));
    } catch (err) {
      return jsonResponse({ ok: false, error: String(err?.message || err) }, 500);
    }
  },
  "POST"
);

for (const action of ["append", "chapter", "draft", "replace"]) {
  app.api(
    "/api/" + action,
    (data) => {
      try {
        return jsonResponse(novel.write(action, parseBody(data)));
      } catch (err) {
        return jsonResponse({ ok: false, error: String(err?.message || err) }, 500);
      }
    },
    "POST"
  );
}

app.api(
  "/api/config",
  async (data) => {
    try {
      const body = parseBody(data);
      let config;
      try {
        config = normalizeConfig({ ...novel.config, ...body }, { strictPath: true });
      } catch (err) {
        return jsonResponse({ error: String(err?.message || err) }, 400);
      }
      saveConfig(config);
      novel.update(config);
      await bridge.setEnabled(config.composerEnabled);
      return jsonResponse(buildStatePayload());
    } catch (err) {
      return jsonResponse({ error: String(err?.message || err) }, 500);
    }
  },
  "POST"
);

app.api(
  "/api/open-file",
  async () => {
    try {
      await openTxtInEditor(novel.config.txtPath);
      return jsonResponse({ ok: true, filePath: novel.config.txtPath });
    } catch (err) {
      console.error("[novel] open file failed", err?.code || err?.name);
      return jsonResponse({ ok: false, error: "无法打开 TXT，请检查文件路径和默认应用" }, 500);
    }
  },
  "POST"
);

async function shutdown() {
  await bridge.setEnabled(false);
  process.exit(0);
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);

await app.run();
void bridge.setEnabled(novel.config.composerEnabled);
