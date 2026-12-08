import { test } from "node:test";
import assert from "node:assert/strict";
import { localLinkPath } from "./open-link";
import { windowsCodexCandidates } from "./windows-codex";

test("Windows links accept drive and file URLs and resolve paths in the right workspace", () => {
  const project = "D:\\Work Folder\\Project";
  assert.equal(localLinkPath("C:/hello%20world/report.md:12:3", project, true), "C:/hello world/report.md");
  assert.equal(localLinkPath("file:///D:/Work%20Folder/Project/%ED%95%9C%EA%B8%80.md", project, true),
    "D:\\Work Folder\\Project\\한글.md");
  assert.equal(localLinkPath(".\\docs\\보고서.md:4", project, true), project + "\\docs\\보고서.md");
  assert.equal(localLinkPath("/work", project, true), "D:\\work");
  assert.equal(localLinkPath("~/documents", project, true, "C:\\Users\\Test"), "C:\\Users\\Test\\documents");
  assert.equal(localLinkPath("/tmp/test:4", "/tmp", false), "/tmp/test:4");
  assert.throws(() => localLinkPath("C:\\tmp\\test", "/tmp", false));
  assert.throws(() => localLinkPath("file://example.invalid/share/file", project, true));
  assert.throws(() => localLinkPath("\\\\.\\pipe\\device", project, true));
  assert.throws(() => localLinkPath("C:\\work\\file.txt:stream", project, true));
});

test("Windows Codex discovery locates standalone and npm native runtimes without executable shims", () => {
  const home = "C:\\Users\\Test";
  const candidates = windowsCodexCandidates({
    Path: '"D:\\Tools Folder";relative-path',
    APPDATA: home + "\\AppData\\Roaming",
    LOCALAPPDATA: home + "\\AppData\\Local",
  }, home, "x64");
  assert.ok(candidates.includes("D:\\Tools Folder\\codex.exe"));
  assert.ok(candidates.includes(home + "\\AppData\\Local\\Programs\\OpenAI\\Codex\\bin\\codex.exe"));
  assert.ok(candidates.includes(home + "\\.codex\\packages\\standalone\\current\\codex.exe"));
  assert.ok(candidates.includes(home + "\\AppData\\Roaming\\npm\\node_modules\\@openai\\codex\\node_modules\\@openai\\codex-win32-x64\\vendor\\x86_64-pc-windows-msvc\\codex\\codex.exe"));
  assert.ok(candidates.every(file => file.endsWith("\\codex.exe") && !file.startsWith("relative-path")));
});
