import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { roleCatalog, readRoleProfile, saveRoleProfile } from './role-profiles';
const fixture=()=>mkdtempSync(path.join(process.cwd(),'.test-artifacts/roles-unit-'));
test('catalog role files are readable and editable without changing bundled defaults',()=>{
  const root=fixture();
  for(const role of roleCatalog){
    const p=readRoleProfile(root,role.id);
    assert.match(p.text,/入社|입사 시 확인 순서/);
    assert.match(p.text,/인수인계/);
    const next=saveRoleProfile(root,role.id,p.text+'\n사용자 정의 기준',p.text);
    assert.match(readFileSync(next.path,'utf8'),/사용자 정의 기준/);
    assert.equal(readRoleProfile(root,role.id).text,next.text);
    assert.throws(()=>saveRoleProfile(root,role.id,'덮어쓰기',p.text),/변경/);
  }
  assert.throws(()=>readRoleProfile(root,'../../outside'),/역할/);
});
test('role library rejects symlink folders and persona files',()=>{
  const root=fixture(),external=fixture();
  symlinkSync(external,path.join(root,'role-prompts'));
  assert.throws(()=>saveRoleProfile(root,'frontend','내용',''),/실제 폴더/);
  const second=fixture();mkdirSync(path.join(second,'role-prompts','프론트엔드 개발자'),{recursive:true});
  symlinkSync(path.join(process.cwd(),'role-prompts','프론트엔드 개발자','인재상.md'),path.join(second,'role-prompts','프론트엔드 개발자','인재상.md'));
  assert.throws(()=>readRoleProfile(second,'frontend'),/일반 파일/);
});
