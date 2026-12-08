const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { electronVersion, targets } = require("./portable-targets.json");

const root = path.resolve(__dirname, "..");
const pkg = require("../package.json");

function command(executable, args) {
  execFileSync(executable, args, { stdio: "inherit", windowsHide: true });
}

function runtimeZip(target, settings, stage) {
  const name = "electron-v" + electronVersion + "-" + target + ".zip";
  const cache = process.env.OFFICE_ELECTRON_ZIP_DIR;
  const cached = cache && path.resolve(cache, name);
  const archive = cached && fs.existsSync(cached) ? cached : path.join(stage, name);
  if (!fs.existsSync(archive)) {
    const url = "https://github.com/electron/electron/releases/download/v" + electronVersion + "/" + name;
    command(process.platform === "win32" ? "curl.exe" : "curl", [
      "--fail", "--silent", "--show-error", "--location", "--retry", "2", "--output", archive, url,
    ]);
  }
  const digest = createHash("sha256").update(fs.readFileSync(archive)).digest("hex");
  if (digest !== settings.sha256) throw new Error("Electron ZIP SHA-256 불일치: " + name);
  return archive;
}

function copyApp(resources) {
  const app = path.join(resources, "app");
  fs.rmSync(path.join(resources, "default_app.asar"), { force: true });
  fs.mkdirSync(path.join(app, "assets"), { recursive: true });
  for (const folder of ["dist", "dist-electron", "role-prompts"]) {
    fs.cpSync(path.join(root, folder), path.join(app, folder), { recursive: true });
  }
  fs.copyFileSync(path.join(root, "assets", "icon.png"), path.join(app, "assets", "icon.png"));
  fs.writeFileSync(path.join(app, "package.json"), JSON.stringify({
    name: pkg.name,
    productName: "Pixel Office",
    version: pkg.version,
    main: pkg.main,
    description: pkg.description,
    portableBuild: true,
  }, null, 2));
}

function macApp(archive, stage, name) {
  const unpacked = path.join(stage, "unpacked");
  command("ditto", ["-x", "-k", archive, unpacked]);
  const app = path.join(stage, name + ".app");
  fs.renameSync(path.join(unpacked, "Electron.app"), app);
  const contents = path.join(app, "Contents");
  const resources = path.join(contents, "Resources");
  copyApp(resources);
  fs.copyFileSync(path.join(root, "assets", "icon.icns"), path.join(resources, "electron.icns"));
  const plist = path.join(contents, "Info.plist");
  for (const [key, value] of Object.entries({
    CFBundleDisplayName: "Pixel Office",
    CFBundleName: "Pixel Office",
    CFBundleIdentifier: "local.pixel-office.desktop",
    CFBundleShortVersionString: pkg.version,
    CFBundleVersion: pkg.version,
    LSApplicationCategoryType: "public.app-category.developer-tools",
  })) command("/usr/libexec/PlistBuddy", ["-c", "Set :" + key + " " + value, plist]);
  command("codesign", ["--force", "--deep", "--sign", "-", app]);
  command("codesign", ["--verify", "--deep", "--strict", app]);
  return app;
}

function windowsApp(archive, stage, name) {
  const { NtExecutable, NtExecutableResource, Resource, Data } = require("resedit");
  const app = path.join(stage, name);
  fs.mkdirSync(app);
  if (process.platform === "win32") command("tar.exe", ["-xf", archive, "-C", app]);
  else command("unzip", ["-q", archive, "-d", app]);
  copyApp(path.join(app, "resources"));
  const electron = path.join(app, "electron.exe");
  const exe = NtExecutable.from(fs.readFileSync(electron), { ignoreCert: true });
  if (exe.newHeader.fileHeader.machine !== 0x8664) throw new Error("Windows x64 Electron 실행 파일이 필요합니다.");
  const resources = NtExecutableResource.from(exe);
  const icons = Data.IconFile.from(fs.readFileSync(path.join(root, "assets", "icon.ico"))).icons.map(icon => icon.data);
  for (const entry of Resource.IconGroupEntry.fromEntries(resources.entries))
    Resource.IconGroupEntry.replaceIconsForResource(resources.entries, entry.id, entry.lang, icons);
  for (const info of Resource.VersionInfo.fromEntries(resources.entries)) {
    const languages = info.getAllLanguagesForStringValues();
    for (const language of languages) {
      info.setFileVersion(pkg.version, language.lang);
      info.setProductVersion(pkg.version, language.lang);
      info.setStringValues(language, {
        CompanyName: "Pixel Office",
        FileDescription: "Pixel Office",
        ProductName: "Pixel Office",
        InternalName: "Pixel Office",
        OriginalFilename: "Pixel Office.exe",
      });
    }
    info.outputToResourceEntries(resources.entries);
  }
  resources.outputResource(exe);
  fs.writeFileSync(path.join(app, "Pixel Office.exe"), Buffer.from(exe.generate()));
  fs.unlinkSync(electron);
  return app;
}

function main() {
  const targetFile = path.join(root, "platform.json");
  const target = process.argv[2] || (fs.existsSync(targetFile) && require(targetFile).target);
  if (!Object.hasOwn(targets, target)) throw new Error("빌드 대상을 darwin-x64 또는 win32-x64로 지정해 주세요.");
  if (target === "darwin-x64" && process.platform !== "darwin")
    throw new Error("Intel Mac 번들의 서명과 ZIP 생성을 위해 macOS에서 빌드해 주세요.");
  if (require("../package-lock.json").packages["node_modules/electron"].version !== electronVersion)
    throw new Error("portable-targets.json의 Electron 버전과 대상별 SHA-256을 업데이트해 주세요.");
  const settings = targets[target];
  const output = path.join(root, "release", settings.output);
  fs.mkdirSync(output, { recursive: true });
  const name = "Pixel Office " + pkg.version;
  const appName = target === "darwin-x64" ? name + ".app" : name;
  const zipName = name + " " + settings.output + ".zip";
  const destination = path.join(output, appName);
  const zipDestination = path.join(output, zipName);
  if (fs.existsSync(destination) || fs.existsSync(zipDestination)) throw new Error("같은 버전의 번들이 이미 있습니다: " + output);
  const stage = fs.mkdtempSync(path.join(output, ".staging-"));
  try {
    const archive = runtimeZip(target, settings, stage);
    const mac = target === "darwin-x64";
    const app = mac ? macApp(archive, stage, name) : windowsApp(archive, stage, name);
    const zip = path.join(stage, zipName);
    if (mac) command("ditto", ["-c", "-k", "--sequesterRsrc", "--keepParent", app, zip]);
    else if (process.platform === "win32") command("tar.exe", ["-a", "-cf", zip, "-C", stage, appName]);
    else execFileSync("zip", ["-q", "-r", zip, appName], { cwd: stage, stdio: "inherit" });
    fs.renameSync(app, destination);
    fs.renameSync(zip, zipDestination);
    console.log(destination);
    console.log(zipDestination);
  } finally {
    fs.rmSync(stage, { force: true, recursive: true });
  }
}

main();
