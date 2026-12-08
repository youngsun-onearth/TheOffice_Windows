import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { readTodo, writeTodo, migrateDepartmentTodo } from './todo-file';
const fixture=()=>mkdtempSync(path.join(process.cwd(),'.test-artifacts/todo-unit-'));
test('To-Do reads existing Markdown, preserves edits and isolates department projects',()=>{
  const a=fixture(),b=fixture();
  assert.equal(readTodo(a).exists,false);
  const first=writeTodo(a,'# To-Do\n- [ ] 첫 업무\n',null);
  assert.equal(first.text,'# To-Do\n- [ ] 첫 업무\n');
  writeTodo(a,'# To-Do\n- [x] 첫 업무\n- [ ] 추가 업무\n',first.text);
  assert.equal(readFileSync(path.join(a,'To-Do.md'),'utf8'),readTodo(a).text);
  assert.equal(readTodo(b).exists,false);
  writeTodo(a,'',readTodo(a).text);assert.equal(readTodo(a).text,'');
});
test('To-Do refuses stale writes, symlinks and directories without touching external files',()=>{
  const a=fixture();writeFileSync(path.join(a,'To-Do.md'),'외부 수정');
  assert.throws(()=>writeTodo(a,'덮어쓰기',null),/변경/);
  assert.throws(()=>writeTodo(a,'덮어쓰기','이전 내용'),/변경/);
  const b=fixture();symlinkSync(path.join(a,'To-Do.md'),path.join(b,'To-Do.md'));
  assert.throws(()=>readTodo(b),/일반 파일/);assert.throws(()=>writeTodo(b,'수정',null),/일반 파일/);
  assert.equal(readTodo(a).text,'외부 수정');
  const c=fixture();mkdirSync(path.join(c,'To-Do.md'));assert.throws(()=>readTodo(c),/일반 파일/);
});

test('department IDs isolate lists in the same project and migration preserves independent snapshots',()=>{
  const root=fixture();writeTodo(root,'기존 공용 목록',null);
  migrateDepartmentTodo(root,'a');migrateDepartmentTodo(root,'b');
  const a=readTodo(root,'a'),b=readTodo(root,'b');
  assert.notEqual(a.path,b.path);assert.equal(a.text,b.text);
  writeTodo(root,'A 변경',a.text,'a');assert.equal(readTodo(root,'b').text,'기존 공용 목록');
  writeTodo(root,'외부에서 바꾼 루트 목록','기존 공용 목록');
  migrateDepartmentTodo(root,'a');assert.equal(readTodo(root,'a').text,'A 변경');
  assert.equal(readTodo(root,'new').exists,false);
  writeTodo(root,'신규 부서 업무',null,'new');
  assert.equal(readTodo(root).text,'외부에서 바꾼 루트 목록');
  assert.throws(()=>writeTodo(root,'과거 A 원문으로 덮어쓰기',a.text,'a'),/변경/);
});

test('department To-Do paths reject traversal and symlinked parent directories',()=>{
  const root=fixture(),external=fixture();
  assert.throws(()=>readTodo(root,'../outside'),/부서 ID/);
  symlinkSync(external,path.join(root,'docs'));
  assert.throws(()=>readTodo(root,'a'),/실제 폴더/);
  assert.throws(()=>writeTodo(root,'내용',null,'a'),/실제 폴더/);
  const second=fixture();mkdirSync(path.join(second,'docs','office','departments'),{recursive:true});
  symlinkSync(external,path.join(second,'docs','office','departments','a'));
  assert.throws(()=>writeTodo(second,'내용',null,'a'),/실제 폴더/);
});
