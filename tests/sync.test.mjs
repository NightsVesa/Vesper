import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { syncShared } from "../scripts/sync.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function collectJsFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules" || entry.name === "dist") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectJsFiles(full, out);
    else if (/\.(?:js|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe("repository hygiene", () => {
  it("keeps all shared files synchronized across Antigravity and Codex plugins", () => {
    const { drifted } = syncShared({ check: true });
    assert.deepEqual(drifted, []);
  });

  it("passes node --check syntax validation on every JS/MJS file", () => {
    const files = collectJsFiles(root);
    assert.ok(files.length >= 15);
    for (const file of files) {
      execFileSync(process.execPath, ["--check", file], { windowsHide: true });
    }
  });
});
