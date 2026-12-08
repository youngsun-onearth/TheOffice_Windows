import path from "node:path";

export function windowsCodexCandidates(
  env: NodeJS.ProcessEnv,
  home: string,
  arch: string,
) {
  const roots = (env.Path ?? env.PATH ?? "").split(";").map(dir => dir.trim().replace(/^"(.*)"$/, "$1"));
  const local = env.LOCALAPPDATA;
  const roaming = env.APPDATA;
  const codexHome = env.CODEX_HOME || path.win32.join(home, ".codex");
  const tag = "win32-" + arch;
  const triple = arch === "arm64" ? "aarch64-pc-windows-msvc" : "x86_64-pc-windows-msvc";
  const result: string[] = [];
  for (const directory of [
    ...roots,
    env.CODEX_INSTALL_DIR,
    local && path.win32.join(local, "Programs", "OpenAI", "Codex", "bin"),
    path.win32.join(codexHome, "packages", "standalone", "current"),
    path.win32.join(codexHome, "packages", "standalone", "current", "bin"),
    path.win32.join(codexHome, "packages", "standalone", "current", "codex"),
    roaming && path.win32.join(roaming, "npm"),
  ]) {
    if (!directory || !path.win32.isAbsolute(directory)) continue;
    result.push(path.win32.join(directory, "codex.exe"));
    const npm = path.win32.join(directory, "node_modules", "@openai");
    for (const pkg of [path.win32.join(npm, "codex", "node_modules", "@openai", "codex-" + tag),
      path.win32.join(npm, "codex-" + tag), path.win32.join(npm, "codex")]) {
      for (const bin of ["bin", "codex"]) result.push(path.win32.join(pkg, "vendor", triple, bin, "codex.exe"));
    }
  }
  return [...new Set(result)];
}
