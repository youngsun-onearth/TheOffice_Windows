import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,mkdirSync,symlinkSync,unlinkSync,existsSync} from 'node:fs';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import {saveAttachments,validateAttachment,MAX_ATTACHMENT_BYTES} from './attachments';
import {Office} from './office';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVioAAAAASUVORK5CYII=','base64');
function root(t:TestContext){const dir=mkdtempSync(path.join(process.cwd(),'.test-artifacts/attachments-unit-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir;}
class Transport extends EventEmitter {
 requests:any[]=[];hold=false;pending=new Map<string,string>();seq=0;
 respond(){}
 async request(method:string,params:any):Promise<any>{
  this.requests.push({method,params});
  if(method==='account/read')return {account:{type:'chatgpt',email:'attachments@test'}};
  if(method==='model/list')return {data:[{id:'test',model:'test',displayName:'Test',isDefault:true}],nextCursor:null};
  if(method==='thread/start')return {thread:{id:`thread-${++this.seq}`}};
  if(method==='thread/resume')return {thread:{id:params.threadId}};
  if(method==='turn/start'){const id=`turn-${++this.seq}`;this.pending.set(params.threadId,id);if(!this.hold)setImmediate(()=>this.finish(params.threadId));return {turn:{id}};}
  return {};
 }
 finish(threadId:string){const id=this.pending.get(threadId)!;this.pending.delete(threadId);this.emit('notification',{method:'item/completed',params:{threadId,turnId:id,item:{id:'answer-'+id,type:'agentMessage',text:'첨부파일을 확인했습니다.',phase:'final_answer'}}});this.emit('notification',{method:'turn/completed',params:{threadId,turn:{id,status:'completed'}}});}
}
async function wait(fn:()=>boolean){for(let i=0;i<500;i++){if(fn())return;await new Promise(r=>setTimeout(r,5));}throw Error('attachment timeout');}
async function fixture(t:TestContext){const project=root(t),transport=new Transport(),office=new Office(path.join(project,'data'),transport,async()=>{},project);await office.connectInfo('/fake/codex');const d=office.createDepartment('첨부 검증',project),m=office.hire(d.id,'담당자','개발','test');await wait(()=>!m.journey);return {project,transport,office,d,m};}
test('managed attachments preserve original bytes and names under isolated project folders',t=>{
 const project=root(t),files=saveAttachments(project,'owner',[{name:'../참고.png',data:png},{name:'참고.png',data:png},{name:'요구사항.md',data:Buffer.from('# 요구사항')}]);
 assert.equal(files[0].name,'참고.png');assert.notEqual(files[0].path,files[1].path);
 assert.ok(files.every(a=>a.path.startsWith(path.join(project,'docs/office/attachments')+path.sep)));
 assert.deepEqual(readFileSync(files[0].path),png);assert.equal(files[2].kind,'file');files.forEach(validateAttachment);
});
test('attachment directories and files reject symlinks and malformed paths',t=>{
 const project=root(t),outside=path.join(project,'outside');mkdirSync(outside);mkdirSync(path.join(project,'docs'));symlinkSync(outside,path.join(project,'docs/office'));
 assert.throws(()=>saveAttachments(project,'owner',[{name:'file.txt',data:png}]),/실제 폴더/);
 unlinkSync(path.join(project,'docs/office'));
 const file=saveAttachments(project,'owner',[{name:'file.txt',data:png}])[0];unlinkSync(file.path);symlinkSync(path.join(project,'data.txt'),file.path);
 assert.throws(()=>validateAttachment(file));assert.throws(()=>validateAttachment({...file,path:path.join(project,'outside.txt')}),/관리 경로/);
});
test('attachment limits and invalid images fail before creating partial copies',t=>{
 const project=root(t);
 assert.throws(()=>saveAttachments(project,'owner',Array.from({length:11},()=>({name:'a.txt',data:png}))),/1~10개/);
 assert.throws(()=>saveAttachments(project,'owner',[{name:'a.txt',data:new Uint8Array(MAX_ATTACHMENT_BYTES+1)}]),/25MB/);
 assert.throws(()=>saveAttachments(project,'owner',[{name:'a.txt',data:png},{name:'invalid.png',data:png}],()=>{throw Error('invalid image');}),/invalid image/);
 assert.equal(existsSync(path.join(project,'docs')),false);
});
test('image and document instructions use native localImage input and readable managed paths, persisting across reload',async t=>{
 const {project,transport,office,m}=await fixture(t);
 const files=office.importAttachments(m.id,[{name:'디자인.png',data:png},{name:'요구사항.txt',data:Buffer.from('버튼을 수정하세요.')}]);
 await office.send(m.id,'이 파일대로 수정하세요.',undefined,files.map(a=>a.id));
 const input=transport.requests.find(r=>r.method==='turn/start').params.input;
 assert.deepEqual(input.slice(1),[{type:'localImage',path:files[0].path}]);assert.ok(input[0].text.includes(JSON.stringify(files[1].path)));
 assert.equal(m.messages.find(msg=>msg.role==='user')!.attachments?.length,2);
 assert.match(m.workLogs![0].request,/디자인.png/);
 const restored=new Office(path.join(project,'data'),new Transport(),async()=>{},project);
 assert.equal(restored.member(m.id).messages.find(msg=>msg.role==='user')!.attachments![0].id,files[0].id);
 assert.equal(restored.attachment(files[1].id).path,files[1].path);
});
test('attachments alone are sendable but empty instructions and foreign or unknown attachments are rejected',async t=>{
 const {office,transport,m,d}=await fixture(t);
 const [file]=office.importAttachments(m.id,[{name:'参考.txt',data:Buffer.from('hello')}]);
 assert.throws(()=>office.validateMessage(m.id,'',[]));assert.throws(()=>office.validateMessage(m.id,'hello',['unknown']),/찾을 수/);
 const other=office.hire(d.id,'다른 담당자','개발','test');
 assert.throws(()=>office.validateMessage(other.id,'읽어줘',[file.id]),/다른 팀원/);
 await office.send(m.id,'',undefined,[file.id]);
 assert.match(transport.requests.find(r=>r.method==='turn/start').params.input[0].text,/첨부한 파일을 확인/);
 unlinkSync(file.path);await assert.rejects(office.send(m.id,'없어진 파일',undefined,[file.id]));
 assert.equal(transport.requests.filter(r=>r.method==='turn/start').length,1);
});
test('queued attachments survive text editing and reload, then reach the next turn in FIFO order',async t=>{
 const {project,office,transport,m}=await fixture(t);transport.hold=true;
 const first=office.send(m.id,'첫 업무');await wait(()=>transport.pending.size===1);
 const [image]=office.importAttachments(m.id,[{name:'다음.png',data:png}]);
 office.queueMessage(m.id,'다음 업무',undefined,[image.id]);const queued=m.queuedMessages![0];
 office.queueMessage(m.id,'수정한 다음 업무',queued.id);
 assert.equal(queued.attachments![0].id,image.id);
 const restored=new Office(path.join(project,'data'),new Transport(),async()=>{},project);
 assert.equal(restored.member(m.id).queuedMessages![0].attachments![0].id,image.id);
 transport.finish(m.threadId!);await wait(()=>transport.requests.filter(r=>r.method==='turn/start').length===2);
 const input=transport.requests.filter(r=>r.method==='turn/start')[1].params.input;
 assert.ok(input[0].text.startsWith('수정한 다음 업무'));assert.deepEqual(input[1],{type:'localImage',path:image.path});
 transport.finish(m.threadId!);await first;assert.equal(m.queuedMessages!.length,0);
});
