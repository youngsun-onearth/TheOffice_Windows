const fs = require("node:fs");
const path = require("node:path");
const { targets } = require("./portable-targets.json");

const root = path.resolve(__dirname, "..");
const output = path.join(root, "platform-projects");
const sources = [
  ".gitignore", "AGENTS.md", "index.html", "package.json", "package-lock.json", "vite.config.ts",
  "tsconfig.json", "tsconfig.electron.json", "assets", "electron", "role-prompts", "scripts", "src",
];
fs.mkdirSync(output, { recursive: true });
for (const [target, settings] of Object.entries(targets)) {
  const project = path.join(output, settings.project);
  if (fs.existsSync(project)) throw new Error("이름이 같은 프로젝트가 이미 있습니다: " + project);
}
for (const [target, settings] of Object.entries(targets)) {
  const project = path.join(output, settings.project);
  fs.mkdirSync(project);
  if (target === "win32-x64")
    fs.copyFileSync(path.join(root, "Start Pixel Office.cmd"), path.join(project, "Start Pixel Office.cmd"));
  for (const file of sources) {
    fs.cpSync(path.join(root, file), path.join(project, file), {
      recursive: true,
      filter: source => path.basename(source) !== ".DS_Store",
    });
  }
  fs.writeFileSync(path.join(project, "platform.json"), JSON.stringify({ target }, null, 2) + "\n");
  fs.mkdirSync(path.join(project, "docs"));
  fs.copyFileSync(path.join(root, "docs", "PORTABLE_BUILD.md"), path.join(project, "docs", "PORTABLE_BUILD.md"));
  fs.copyFileSync(path.join(root, "docs", "PORTABLE_BUILD.md"), path.join(project, "README.md"));
}
console.log("독립 빌드용 프로젝트: " + output);
