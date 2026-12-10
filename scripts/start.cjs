const { spawn } = require("node:child_process");
const path = require("node:path");
const { existsSync } = require("node:fs");
const root = path.resolve(__dirname, "..");
if (!existsSync(path.join(root, "dist/index.html")) || !existsSync(path.join(root, "dist-electron/main.js"))) {
  console.error("Build the app first: npm run build (or double-click Start Pixel Office.cmd).");
  process.exit(1);
}
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.PIXEL_OFFICE_DEV;
const child = spawn(require("electron"), [root], { cwd: root, env, stdio: "inherit" });
child.on("error", error => { console.error("Pixel Office could not start:", error.message); process.exitCode = 1; });
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => child.kill(signal));
