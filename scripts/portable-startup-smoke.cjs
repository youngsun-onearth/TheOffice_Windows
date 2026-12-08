const { _electron: electron } = require("./test-electron.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

async function main() {
  const executablePath = process.env.OFFICE_TEST_APP;
  if (!executablePath) throw new Error("OFFICE_TEST_APP이 패키지 실행 파일을 가리켜야 합니다.");
  const artifacts = path.resolve(".test-artifacts");
  fs.mkdirSync(artifacts, { recursive: true });
  const root = fs.mkdtempSync(path.join(artifacts, "portable-startup-"));
  const data = path.join(root, "data");
  const project = path.join(root, "공용 작업 폴더");
  fs.mkdirSync(project);
  const windows = process.platform === "win32";
  const app = await electron.launch({
    executablePath,
    cwd: root,
    args: ["--disable-gpu"],
    env: {
      ...process.env,
      PIXEL_OFFICE_DATA: data,
      PIXEL_OFFICE_DESKTOP_IPC: windows ? "\\\\.\\pipe\\pixel-office-test-" + process.pid : path.join(root, "unused.sock"),
      // Never consult a real account in a fresh-profile test.
      CODEX_CLI_PATH: windows ? process.execPath : "/usr/bin/false",
    },
  });
  try {
    const page = await app.firstWindow();
    const local = await app.evaluate(({ app }) => {
      const load = process.getBuiltinModule("module").createRequire(app.getAppPath() + "/package.json");
      return { arch: process.arch, platform: process.platform, pkg: load("./package.json") };
    });
    assert.equal(local.arch, "x64");
    assert.equal(local.pkg.portableBuild, true);
    assert.equal(local.pkg.officeProject, undefined);
    await page.getByRole("button", { name: "연결 및 설정", exact: true }).dispatchEvent("click");
    const dialog = page.getByRole("dialog", { name: "Codex와 연결하기" });
    const workspace = path.join(data, "workspace");
    await dialog.getByText(workspace, { exact: true }).waitFor();
    assert.equal(fs.statSync(workspace).isDirectory(), true);
    assert.ok((await page.evaluate(() => window.office.roleProfiles())).length > 0);
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    }, project);
    await dialog.getByRole("button", { name: "에린·경리 작업 폴더 선택" }).dispatchEvent("click");
    await dialog.getByText(fs.realpathSync(project), { exact: true }).waitFor();
    const saved = JSON.parse(fs.readFileSync(path.join(data, "office.json"), "utf8"));
    assert.equal(saved.officeProject, fs.realpathSync(project));
    console.log("PASS: " + local.platform + "-" + local.arch + " packaged startup, default workspace, bundled roles and folder selection");
  } finally {
    await app.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
