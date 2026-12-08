import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,symlinkSync,mkdirSync,existsSync,rmSync} from 'node:fs';
import path from 'node:path';
import {readProjectGuidelines,writeProjectGuidelines,projectGuidelinesInput} from './project-guidelines';
const fixture=()=>mkdtempSync(path.join(process.cwd(),'.test-artifacts/guidelines-unit-'));

test('project AGENTS.md reads and saves exact Markdown with stale-write protection and project isolation',t=>{
  const a=fixture(),b=fixture();t.after(()=>{rmSync(a,{recursive:true,force:true});rmSync(b,{recursive:true,force:true});});
  assert.equal(readProjectGuidelines(a).exists,false);assert.equal(existsSync(path.join(a,'AGENTS.md')),false);
  const text='# 부서 지침\r\n\r\n- 변경 전에 계약을 확인합니다.\r\n';
  const file=writeProjectGuidelines(a,text,null);assert.equal(readFileSync(file.path,'utf8'),text);
  assert.equal(readProjectGuidelines(b).text,'');
  writeFileSync(file.path,'외부 편집');
  assert.throws(()=>writeProjectGuidelines(a,'덮어쓰기',text),/변경/);
  assert.equal(readProjectGuidelines(a).text,'외부 편집');
  writeProjectGuidelines(a,'','외부 편집');assert.equal(projectGuidelinesInput(a),'');
  writeProjectGuidelines(a,'새 지침','');assert.match(projectGuidelinesInput(a),/새 지침/);
  assert.ok(projectGuidelinesInput(a).includes(file.path));
});

test('guideline editor refuses symlinks, directories and oversized input without changing unrelated files',t=>{
  const root=fixture(),outside=fixture();t.after(()=>{rmSync(root,{recursive:true,force:true});rmSync(outside,{recursive:true,force:true});});
  const original=path.join(outside,'original');writeFileSync(original,'유지');
  const file=path.join(root,'AGENTS.md');symlinkSync(original,file);
  assert.throws(()=>readProjectGuidelines(root),/일반 파일/);assert.throws(()=>writeProjectGuidelines(root,'변경',null),/일반 파일/);
  assert.equal(readFileSync(original,'utf8'),'유지');rmSync(file);mkdirSync(file);
  assert.throws(()=>readProjectGuidelines(root),/일반 파일/);rmSync(file,{recursive:true});
  assert.throws(()=>writeProjectGuidelines(root,'x'.repeat(1024*1024+1),null),/1MB/);
  assert.equal(existsSync(file),false);
  writeFileSync(file,'x'.repeat(1024*1024+1));assert.throws(()=>readProjectGuidelines(root),/1MB/);
});
