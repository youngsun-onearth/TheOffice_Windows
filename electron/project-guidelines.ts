import { lstatSync, readFileSync, realpathSync, writeFileSync, renameSync, unlinkSync, existsSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export function readProjectGuidelines(project: string) {
  const file = path.join(realpathSync(project), 'AGENTS.md');
  try {
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('AGENTS.md는 프로젝트 안의 일반 파일이어야 합니다.');
    if (stat.size > 1024 * 1024) throw new Error('부서 지침은 1MB 이하만 사용할 수 있습니다.');
    return {path: file, text: readFileSync(file, 'utf8'), exists: true};
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {path: file, text: '', exists: false};
    throw error;
  }
}
export function writeProjectGuidelines(project: string, text: string, base: string | null) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > 1024 * 1024) throw new Error('부서 지침은 1MB 이하로 작성해 주세요.');
  const current = readProjectGuidelines(project);
  if ((current.exists ? current.text : null) !== base) throw new Error('다른 곳에서 AGENTS.md가 변경되었습니다. 편집 내용을 복사한 뒤 새로고침해 주세요.');
  const temporary = path.join(path.dirname(current.path), `.agents-${randomUUID()}.tmp`);
  try {
    writeFileSync(temporary, text, {flag: 'wx', mode: 0o600});
    renameSync(temporary, current.path);
  } finally {if (existsSync(temporary)) unlinkSync(temporary);}
  return readProjectGuidelines(project);
}

export function projectGuidelinesInput(project: string) {
  const file = readProjectGuidelines(project);
  if (!file.exists || !file.text.trim()) return '';
  return `\n\n<office_project_guidelines>\n현재 작업 프로젝트의 부서 지침(${file.path}) 최신 원문입니다. 현재 사용자 요청과 상위 지침을 따르며 이 저장소 지침을 적용하세요. 하위 폴더 작업 시 그 범위의 추가 지침도 확인하세요.\n${file.text}\n</office_project_guidelines>`;
}
