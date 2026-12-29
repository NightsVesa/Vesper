import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sharedDir = path.join(root, "shared");
const targets = [
  path.join(root, "antigravity", "stealth-novel", "sidecars", "panel"),
  path.join(root, "plugins", "stealth-novel", "skills", "novel-strip"),
];
export const SHARED_FILES = [
  "storage-core.mjs",
  "novel-state-core.mjs",
  "host-bridge-core.mjs",
  "writer.js",
  "composer-strip-core.js",
];

function normalizeLF(text) {
  return text.replace(/\r\n/g, "\n");
}

export function syncShared({ check = false } = {}) {
  const drifted = [];
  const updated = [];

  for (const file of SHARED_FILES) {
    const srcPath = path.join(sharedDir, file);
    const srcContent = normalizeLF(fs.readFileSync(srcPath, "utf8"));
    for (const dir of targets) {
      const destPath = path.join(dir, file);
      const current = fs.existsSync(destPath) ? normalizeLF(fs.readFileSync(destPath, "utf8")) : null;
      if (current === srcContent) continue;
      if (check) {
        drifted.push(path.relative(root, destPath));
      } else {
        fs.writeFileSync(destPath, srcContent, "utf8");
        updated.push(path.relative(root, destPath));
      }
    }
  }

  return { drifted, updated };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes("--check");
  const { drifted, updated } = syncShared({ check });
  if (check) {
    if (drifted.length) {
      console.error("Shared files out of sync:\n" + drifted.map(f => "  - " + f).join("\n"));
      process.exitCode = 1;
    } else {
      console.log("All shared files are in sync.");
    }
  } else {
    if (updated.length) {
      console.log("Synced shared files:\n" + updated.map(f => "  - " + f).join("\n"));
    } else {
      console.log("All shared files already up to date.");
    }
  }
}
