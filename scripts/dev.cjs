const { spawn, execFileSync } = require("node:child_process");
const http = require("node:http");
const path = require("node:path");
execFileSync(process.execPath, [require.resolve("typescript/bin/tsc"), "-p", "tsconfig.electron.json"], {
  stdio: "inherit",
});
const vite = spawn(process.execPath, [path.join(path.dirname(require.resolve("vite/package.json")), "bin", "vite.js")], { stdio: "inherit" });
let electron;
function check() {
  const req = http.get("http://127.0.0.1:5173", (res) => {
    res.resume();
    const env = { ...process.env, PIXEL_OFFICE_DEV: "1" };
    delete env.ELECTRON_RUN_AS_NODE;
    electron = spawn(require("electron"), ["."], { stdio: "inherit", env });
    electron.on("exit", () => {
      vite.kill();
      process.exit();
    });
  });
  req.on("error", () => setTimeout(check, 250));
}
check();
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    electron?.kill();
    vite.kill();
    process.exit();
  });
