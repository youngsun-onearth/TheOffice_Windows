import { realpath, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import type { Shell } from "electron";

const scheme = /^[a-z][a-z\d+.-]*:/i;
const controls = /[\u0000-\u001f\u007f]/;
const drivePath = /^[a-z]:[\\/]/i;
const devicePath = /^[\\/]{2}[.?][\\/]/;
const bundleExtension = /\.(?:app|appex|bundle|framework|kext|pkg|plugin|prefpane|xpc)$/i;
const lineReference = /(?::\d+(?::\d+)?|#L\d+(?:-L\d+)?)$/i;

export function localLinkPath(href: string, baseDirectory: unknown, windows = process.platform === "win32", home = homedir()) {
  const local = windows ? "이 PC" : "이 Mac";
  const nativePath = windows ? path.win32 : path.posix;
  const invalid = (value: string) => controls.test(value) || (windows ? devicePath.test(value) : value.includes("\\"));
  let localPath: string;
  if (/^file:\/\//i.test(href)) {
    try {
      const url = new URL(href);
      if (url.hostname) throw new Error();
      localPath = fileURLToPath(url, { windows });
    } catch {
      throw new Error(local + "의 파일 주소를 확인해 주세요.");
    }
  } else {
    if ((scheme.test(href) && !(windows && drivePath.test(href))) || href.startsWith("//") || href.startsWith("#"))
      throw new Error("지원하는 링크는 웹 주소와 " + local + "의 파일 경로입니다.");
    try {
      localPath = decodeURIComponent(href);
    } catch {
      throw new Error("파일 경로를 확인해 주세요.");
    }
  }
  if (!localPath || invalid(localPath)) throw new Error("파일 경로를 확인해 주세요.");
  if (windows) {
    const offset = drivePath.test(localPath) ? 2 : 0;
    const tail = localPath.slice(offset);
    if (tail.includes(":")) localPath = localPath.replace(/:\d+(?::\d+)?$/, "");
    if (localPath.slice(offset).includes(":")) throw new Error("파일 경로를 확인해 주세요.");
  }
  if (/^~[\\/]/.test(localPath)) localPath = nativePath.resolve(home, localPath.slice(2));
  if (windows && /^[\\/](?![\\/])/.test(localPath)) {
    if (typeof baseDirectory !== "string" || !drivePath.test(baseDirectory) || invalid(baseDirectory))
      throw new Error("경로에 드라이브 문자나 프로젝트 폴더가 필요합니다.");
    localPath = nativePath.resolve(baseDirectory, localPath);
  }
  if (!nativePath.isAbsolute(localPath)) {
    if (typeof baseDirectory !== "string" || !nativePath.isAbsolute(baseDirectory) || invalid(baseDirectory))
      throw new Error("상대 경로를 열 프로젝트 폴더를 찾을 수 없습니다.");
    localPath = nativePath.resolve(baseDirectory, localPath);
  }
  if (invalid(localPath)) throw new Error("파일 경로를 확인해 주세요.");
  return localPath;
}

export async function openLink(
  shell: Pick<Shell, "openExternal" | "openPath" | "showItemInFolder">,
  href: unknown,
  baseDirectory: unknown,
) {
  if (typeof href !== "string" || !href || controls.test(href))
    throw new Error("링크 주소를 확인해 주세요.");

  if (/^https?:\/\/[^/]/i.test(href) || /^\/\/[^/]/.test(href)) {
    if (href.includes("\\")) throw new Error("웹 주소를 확인해 주세요.");
    const url = URL.parse(href, "https://localhost");
    if (!url?.hostname) throw new Error("웹 주소를 확인해 주세요.");
    await shell.openExternal(url.href);
    return;
  }

  const windows = process.platform === "win32";
  const fileManager = windows ? "파일 탐색기" : "Finder";
  let localPath = localLinkPath(href, baseDirectory, windows);

  // Preserve real names containing colons or hashes before trying Codex line references.
  let resolvedPath = await realpath(localPath).catch(() => undefined);
  if (!resolvedPath) {
    const withoutLine = localPath.replace(lineReference, "");
    if (withoutLine !== localPath) {
      localPath = withoutLine;
      resolvedPath = await realpath(localPath).catch(() => undefined);
    }
  }
  if (!resolvedPath) throw new Error("링크의 파일이나 폴더를 찾을 수 없습니다.");

  const item = await stat(resolvedPath);
  if (item.isDirectory() && (windows || !bundleExtension.test(path.basename(resolvedPath)))) {
    const error = await shell.openPath(resolvedPath);
    if (error) throw new Error(fileManager + "에서 폴더를 열 수 없습니다. " + error);
  } else if (item.isFile() || item.isDirectory()) {
    shell.showItemInFolder(localPath);
  } else {
    throw new Error(fileManager + "에서 열 수 있는 파일이나 폴더를 확인해 주세요.");
  }
}
