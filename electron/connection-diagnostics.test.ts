import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, symlinkSync, rmSync } from 'node:fs';
import path from 'node:path';
import { writeConnectionDiagnostic } from './connection-diagnostics';

test('connection diagnostics allow only metadata, rotate bounded logs and reject symlinks', () => {
  const root = mkdtempSync(path.join(process.cwd(), '.test-artifacts/connection-diagnostics-'));
  const file = path.join(root, 'connection-diagnostics.jsonl');
  try {
    writeConnectionDiagnostic(root, {event:'rpc-timeout',method:'thread/read',requestId:12,threadId:'thread-id',elapsedMs:5000,prompt:'private prompt',auth:'private auth',status:'private contents with spaces'});
    const row = JSON.parse(readFileSync(file,'utf8'));
    assert.equal(row.requestId,12);assert.equal(row.method,'thread/read');
    assert.equal(row.prompt,undefined);assert.equal(row.auth,undefined);assert.equal(row.status,undefined);
    writeFileSync(file,'x'.repeat(1024*1024));
    writeConnectionDiagnostic(root,{event:'rpc-reply'});
    assert.ok(existsSync(file+'.1'));assert.ok(readFileSync(file).length<1000);
    rmSync(file);symlinkSync(file+'.1',file);
    const before=readFileSync(file+'.1','utf8');writeConnectionDiagnostic(root,{event:'rpc-start'});
    assert.equal(readFileSync(file+'.1','utf8'),before);
    rmSync(file);const missing=path.join(root,'must-not-be-created');symlinkSync(missing,file);
    writeConnectionDiagnostic(root,{event:'rpc-start'});assert.equal(existsSync(missing),false);
  } finally {rmSync(root,{recursive:true,force:true});}
});
