const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
if (process.platform !== "darwin")
  throw new Error("이 패키징 스크립트는 Mac에서 실행하세요.");
const root = path.resolve(__dirname, "..");
const pkg = require("../package.json");
// Build a separate candidate while the currently installed app is serving a turn.
const outputIndex = process.argv.indexOf("--output");
const target = outputIndex >= 0
  ? path.resolve(process.argv[outputIndex + 1] || "")
  : path.join(root,"release",`mac-${process.arch}`,`Pixel Office ${pkg.version}.app`);
if (!target.startsWith(path.join(root,"release")+path.sep) || !target.endsWith(".app")) throw new Error("출력 경로는 release 폴더 아래의 .app이어야 합니다.");
const runningBundle = path.join(target,"Contents","MacOS","Electron");
const processes = execFileSync("ps", ["-axo", "comm="], { encoding: "utf8" })
  .split("\n")
  .map((s) => s.trim());
if (processes.includes(runningBundle))
  throw new Error(
    "Pixel Office가 실행 중입니다. 진행 중인 작업이 끝난 뒤 앱을 종료하고 패키징하세요. 에린은 자신의 실행 앱을 교체할 수 없습니다.",
  );
const assets = path.join(root, "assets");
fs.mkdirSync(assets, { recursive: true });
const icon = path.join(assets, "icon.png");
execFileSync("swift", [path.join(__dirname, "icon.swift"), icon]);
const iconset = path.join(assets, "icon.iconset");
fs.mkdirSync(iconset, { recursive: true });
for (const size of [16, 32, 128, 256, 512])
  for (const scale of [1, 2]) {
    execFileSync(
      "sips",
      [
        "-z",
        String(size * scale),
        String(size * scale),
        icon,
        "--out",
        path.join(
          iconset,
          `icon_${size}x${size}${scale === 2 ? "@2x" : ""}.png`,
        ),
      ],
      { stdio: "pipe" },
    );
  }
execFileSync("iconutil", [
  "-c",
  "icns",
  iconset,
  "-o",
  path.join(assets, "icon.icns"),
]);
fs.rmSync(iconset, { recursive: true });
if (fs.existsSync(target)) fs.rmSync(target, { recursive: true });
fs.mkdirSync(path.dirname(target), { recursive: true });
const electronApp = path.resolve(path.dirname(require("electron")), "../..");
fs.cpSync(electronApp, target, {
  recursive: true,
  dereference: false,
  verbatimSymlinks: true,
});
const contents = path.join(target, "Contents");
const resources = path.join(contents, "Resources");
fs.rmSync(path.join(resources, "default_app.asar"), { force: true });
const appDir = path.join(resources, "app");
fs.mkdirSync(appDir, { recursive: true });
for (const dir of ["dist", "dist-electron", "role-prompts"])
  fs.cpSync(path.join(root, dir), path.join(appDir, dir), { recursive: true });
fs.writeFileSync(
  path.join(appDir, "package.json"),
  JSON.stringify({
    name: "pixel-office",
    productName: "Pixel Office",
    version: pkg.version,
    main: "dist-electron/main.js",
    description: pkg.description,
    officeProject: root,
  }),
);
fs.copyFileSync(
  path.join(assets, "icon.icns"),
  path.join(resources, "electron.icns"),
);
const plist = path.join(contents, "Info.plist");
for (const [key, value] of Object.entries({
  CFBundleDisplayName: "Pixel Office",
  CFBundleName: "Pixel Office",
  CFBundleIdentifier: "local.pixel-office.desktop",
  CFBundleShortVersionString: pkg.version,
  CFBundleVersion: pkg.version,
  LSApplicationCategoryType: "public.app-category.developer-tools",
})) {
  execFileSync("/usr/libexec/PlistBuddy", [
    "-c",
    `Set :${key} ${value}`,
    plist,
  ]);
}
// Ad-hoc signing makes the modified local bundle runnable. No upload or distribution occurs.
execFileSync("codesign", ["--force", "--deep", "--sign", "-", target], {
  stdio: "inherit",
});
console.log(`Local Mac app ready: ${target}`);
