import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { syncShared } from "./sync.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { drifted } = syncShared({ check: true });
if (drifted.length) {
  console.error("Refusing to pack: shared files out of sync. Run `npm run sync` first.");
  for (const f of drifted) console.error("  - " + f);
  process.exit(1);
}

const agPkg = JSON.parse(fs.readFileSync(path.join(root, "antigravity", "stealth-novel", "plugin.json"), "utf8"));
const codexPkg = JSON.parse(fs.readFileSync(path.join(root, "plugins", "stealth-novel", ".codex-plugin", "plugin.json"), "utf8"));

const distDir = path.join(root, "dist");
fs.mkdirSync(distDir, { recursive: true });

const agZip = path.join(distDir, `Vesper-Antigravity-${agPkg.version}.zip`);
const codexZip = path.join(distDir, `Vesper-Codex-${codexPkg.version}.zip`);
for (const z of [agZip, codexZip]) fs.rmSync(z, { force: true });

if (process.platform !== "win32") {
  console.error("pack.mjs currently uses Windows PowerShell Compress-Archive.");
  process.exit(1);
}

const powershell = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");

execFileSync(powershell, [
  "-NoProfile", "-NonInteractive", "-Command",
  "Compress-Archive -LiteralPath $env:SRC -DestinationPath $env:DST -Force",
], {
  windowsHide: true,
  env: { ...process.env, SRC: path.join(root, "antigravity", "stealth-novel"), DST: agZip },
});

execFileSync(powershell, [
  "-NoProfile", "-NonInteractive", "-Command",
  "Compress-Archive -LiteralPath @($env:SRC1, $env:SRC2) -DestinationPath $env:DST -Force",
], {
  windowsHide: true,
  env: {
    ...process.env,
    SRC1: path.join(root, ".agents"),
    SRC2: path.join(root, "plugins"),
    DST: codexZip,
  },
});

console.log("Packed:");
console.log("  -", path.relative(root, agZip));
console.log("  -", path.relative(root, codexZip));
