import { lstatSync, readFileSync, realpathSync, writeFileSync, renameSync, unlinkSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

function todoPath(project: string, departmentId?: string, create = false) {
  let dir = realpathSync(project);
  if (departmentId !== undefined) {
    if (!/^[a-zA-Z0-9-]{1,80}$/.test(departmentId)) throw new Error('잘못된 부서 ID입니다.');
    for (const part of ['docs', 'office', 'departments', departmentId]) {
      dir = path.join(dir, part);
      try {
        const stat = lstatSync(dir);
        if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('To-Do 폴더는 프로젝트 내부의 실제 폴더여야 합니다.');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        if (create) mkdirSync(dir);
      }
    }
  }
  return path.join(dir, 'To-Do.md');
}
export function readTodo(project: string, departmentId?: string) {
  const file = todoPath(project, departmentId);
  try {
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('To-Do.md는 프로젝트 안의 일반 파일이어야 합니다.');
    if (stat.size > 1024 * 1024) throw new Error('To-Do.md는 1MB 이하만 편집할 수 있습니다.');
    return { path: file, text: readFileSync(file, 'utf8'), exists: true };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { path: file, text: '', exists: false };
    throw error;
  }
}
export function writeTodo(project: string, text: string, base: string | null, departmentId?: string) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > 1024 * 1024) throw new Error('To-Do는 1MB 이하로 작성해 주세요.');
  const current = readTodo(project, departmentId);
  if ((current.exists ? current.text : null) !== base) throw new Error('다른 곳에서 To-Do.md가 변경되었습니다. 내용을 복사해 둔 뒤 새로고침해 주세요.');
  todoPath(project, departmentId, true);
  const temp = path.join(path.dirname(current.path), `.todo-${randomUUID()}.tmp`);
  try {
    writeFileSync(temp, text, { flag: 'wx', mode: 0o600 });
    renameSync(temp, current.path);
  } finally { if (existsSync(temp)) unlinkSync(temp); }
  return readTodo(project, departmentId);
}

// Snapshot a legacy shared list only for pre-existing departments, once. Never
// move/delete the original or overwrite a department list already on disk.
export function migrateDepartmentTodo(project: string, departmentId: string) {
  if (readTodo(project, departmentId).exists) return;
  const legacy = readTodo(project);
  if (legacy.exists) writeTodo(project, legacy.text, null, departmentId);
}
