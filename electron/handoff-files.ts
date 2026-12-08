import { existsSync, lstatSync, mkdirSync, realpathSync, renameSync, writeFileSync, unlinkSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { Handoff } from "./types";

function directory(project: string, create: boolean) {
  const root = realpathSync(project);
  let dir = root;
  for (const part of ["docs", "office"]) {
    dir = path.join(dir, part);
    if (existsSync(dir)) {
      if (lstatSync(dir).isSymbolicLink() || !lstatSync(dir).isDirectory())
        throw new Error("docs/office는 실제 프로젝트 내부 폴더여야 합니다.");
    } else if (create) mkdirSync(dir);
  }
  return { root, dir };
}

export function writeManagedHandoff(project: string, ownerId: string, handoff: Handoff, imported = false, preserve = false): Handoff {
  if (!/^[a-zA-Z0-9-]{1,80}$/.test(ownerId)) throw new Error("잘못된 팀원 식별자입니다.");
  const {root, dir} = directory(project, true);
  const file = path.join(dir, `${imported ? "import" : "handoff"}-${ownerId}.md`);
  if (existsSync(file) && (!lstatSync(file).isFile() || lstatSync(file).isSymbolicLink()))
    throw new Error("인수인계 저장 위치가 일반 파일이 아닙니다.");
  if (!preserve || !existsSync(file)) {
    const temp = path.join(dir, `.${randomUUID()}.tmp`);
    try {
      writeFileSync(temp, handoff.text, {mode: 0o600, flag: "wx"});
      renameSync(temp, file);
    } finally {
      if (existsSync(temp)) unlinkSync(temp);
    }
  }
  return {...handoff, path: file, managed: true, projectPath: root};
}

export function validateManagedHandoff(h: Handoff) {
  if (!h.managed || !h.projectPath) throw new Error("이 파일은 앱에서 관리하는 인수인계 복사본이 아닙니다.");
  const {dir} = directory(h.projectPath, false);
  if (path.dirname(h.path) !== dir || !/^(handoff|import)-[a-zA-Z0-9-]+\.md$/.test(path.basename(h.path)))
    throw new Error("인수인계 파일 경로가 관리 폴더와 일치하지 않습니다.");
  if (existsSync(h.path) && (!lstatSync(h.path).isFile() || lstatSync(h.path).isSymbolicLink()))
    throw new Error("일반 인수인계 파일만 삭제할 수 있습니다.");
}
