const { spawn, execFileSync } = require("node:child_process");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
let server, electron, stopping = false;
async function stop(code) {
  if (stopping) return;
  stopping = true;
  electron?.kill();
  await server?.close();
  process.exitCode = code;
}
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => void stop(0));

(async () => {
  execFileSync(process.execPath, [require.resolve("typescript/bin/tsc"), "-p", "tsconfig.electron.json"], {
    cwd: root, stdio: "inherit", windowsHide: true,
  });
  // Await our own server. A port conflict must fail instead of opening another app's URL.
  const { createServer } = await import("vite");
  server = await createServer({ root, configFile: path.join(root, "vite.config.ts") });
  await server.listen();
  server.printUrls();
  if (stopping) { await server.close(); return; }
  const env = { ...process.env, PIXEL_OFFICE_DEV: "1" };
  delete env.ELECTRON_RUN_AS_NODE;
  electron = spawn(require("electron"), [root], { cwd: root, stdio: "inherit", env });
  electron.on("error", error => { console.error(error.message); void stop(1); });
  electron.on("exit", (code, signal) => void stop(code ?? (signal ? 1 : 0)));
})().catch(async error => {
  console.error("Pixel Office development startup failed:", error.message);
  await stop(1);
});
