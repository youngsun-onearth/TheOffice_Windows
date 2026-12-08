import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,symlinkSync,readFileSync} from 'node:fs';
import path from 'node:path';import {tmpdir} from 'node:os';
import {writeManagedHandoff,validateManagedHandoff} from './handoff-files';
import type {Handoff} from './types';
test('managed handoff writes/deletion cannot escape through paths or symlinked project folders',()=>{
 const root=mkdtempSync(path.join(tmpdir(),'handoff-files-')),project=path.join(root,'project'),outside=path.join(root,'outside');mkdirSync(project);mkdirSync(outside);
 const h:Handoff={text:'# 기록',path:'',source:'codex',at:1,instructionCount:1};
 symlinkSync(outside,path.join(project,'docs'));
 assert.throws(()=>writeManagedHandoff(project,'worker',h),/실제 프로젝트 내부/);
 const plain=path.join(root,'plain');mkdirSync(plain);const managed=writeManagedHandoff(plain,'worker',h);
 const external=path.join(outside,'keep.md');writeFileSync(external,'keep');
 assert.throws(()=>validateManagedHandoff({...managed,path:external}),/관리 폴더/);
 assert.throws(()=>writeManagedHandoff(plain,'../outside',h),/식별자/);
 assert.throws(()=>validateManagedHandoff({...h,path:external}),/관리하는/);
 assert.equal(readFileSync(external,'utf8'),'keep');
});
