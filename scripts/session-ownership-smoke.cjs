const { _electron:electron }=require('./test-electron.cjs');
const net=require('node:net'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const root=fs.mkdtempSync(path.join(process.cwd(),'.test-artifacts/ownership-ui-')),data=path.join(root,'data'),endpoint=process.platform==='win32'?'\\\\.\\pipe\\pixel-office-ownership-'+process.pid:path.join(root,'desktop.sock');fs.mkdirSync(data);
 let phase='working';const messages=[],sockets=new Set();
 const server=net.createServer(socket=>{sockets.add(socket);socket.on('close',()=>sockets.delete(socket));let buffer=Buffer.alloc(0);
  const send=m=>{const b=Buffer.from(JSON.stringify(m)),h=Buffer.alloc(4);h.writeUInt32LE(b.length);socket.write(Buffer.concat([h,b]));};
  socket.on('data',b=>{buffer=Buffer.concat([buffer,b]);while(buffer.length>=4&&buffer.length>=buffer.readUInt32LE(0)+4){const size=buffer.readUInt32LE(0),m=JSON.parse(buffer.subarray(4,size+4));buffer=buffer.subarray(size+4);messages.push(m);
   if(m.method==='initialize')send({type:'response',requestId:m.requestId,resultType:'success',result:{clientId:'office-observer'}});
   if(m.method==='thread-owner-discovery')send({type:'response',requestId:m.requestId,resultType:phase==='returned'?'error':'success',error:phase==='returned'?'no-client-found':undefined,handledByClientId:'desktop'});
   if(m.method==='thread-stream-following-changed'&&m.params.following)send({type:'broadcast',sourceClientId:'desktop',method:'thread-stream-state-changed',version:13,params:{conversationId:'external-thread',hostId:'local',change:{type:'snapshot',conversationState:{id:'external-thread',hostId:'local',threadRuntimeStatus:{type:phase==='working'?'active':'idle'}}}}});
  }});
 });await new Promise(r=>server.listen(endpoint,r));
 const stub=path.join(root,'codex-stub');
 fs.writeFileSync(stub,`#!/usr/bin/env node
const fs=require('node:fs');require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.id===undefined)return;fs.appendFileSync(${JSON.stringify(path.join(root,'rpc'))},JSON.stringify(m)+'\\n');let result={};
if(m.method==='model/list')result={data:[{id:'test',model:'test',displayName:'Test',isDefault:true}],nextCursor:null};
if(m.method==='account/read')result={account:{type:'chatgpt',email:'test@local'}};
if(m.method==='thread/resume'){if(fs.readFileSync(${JSON.stringify(path.join(root,'phase'))},'utf8')!=='returned'){process.stdout.write(JSON.stringify({id:m.id,error:{message:'thread external-thread already has an active writer'}})+'\\n');return;}result={thread:{id:m.params.threadId}};}
process.stdout.write(JSON.stringify({id:m.id,result})+'\\n');});`,{mode:0o755});
 fs.writeFileSync(path.join(root,'phase'),phase);
 fs.writeFileSync(path.join(data,'office.json'),JSON.stringify({version:1,officeProject:root,codexPath:stub,departments:[{id:'dept',name:'연결 검증부',projectPath:root,color:'#739477',createdAt:Date.now()}],members:[{id:'member',departmentId:'dept',name:'상태 팀원',role:'개발',model:'test',access:'project',position:'developer',appearance:{gender:'female',style:1},seat:0,color:0,generation:1,status:'idle',threadId:'external-thread',messages:[],instructionCount:2,createdAt:Date.now()}],archives:[],activities:[]}));
 const env={...process.env,PIXEL_OFFICE_DATA:data,PIXEL_OFFICE_DESKTOP_IPC:endpoint};delete env.ELECTRON_RUN_AS_NODE;
 let app;
 try{
  app=await electron.launch({args:['.'],env});const page=await app.firstWindow();
  await page.getByRole('button',{name:'상태 팀원 대화 열기',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.external-session-notice')?.textContent.includes('ChatGPT에서 업무 중'));
  assert.equal(await page.getByRole('textbox',{name:'업무 지시',exact:true}).count(),0);
  await page.screenshot({path:'.test-artifacts/ownership-external-working.png'});
  phase='idle';fs.writeFileSync(path.join(root,'phase'),phase);
  await page.waitForFunction(()=>document.querySelector('.external-session-notice')?.textContent.includes('세션 반환 대기'));
  await page.screenshot({path:'.test-artifacts/ownership-idle-wait.png'});
  phase='returned';fs.writeFileSync(path.join(root,'phase'),phase);
  await page.getByRole('textbox',{name:'업무 지시',exact:true}).waitFor();
  const state=await page.evaluate(()=>window.office.snapshot());
  assert.equal(state.state.members[0].threadId,'external-thread');assert.equal(state.state.members[0].instructionCount,2);
  assert.equal(state.state.members[0].externalSession,undefined);
  const rpc=fs.readFileSync(path.join(root,'rpc'),'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rpc.filter(m=>m.method==='turn/start').length,0);
  assert.ok(rpc.some(m=>m.method==='thread/resume'));
  assert.ok(messages.every(m=>['initialize','thread-owner-discovery','thread-stream-following-changed'].includes(m.method)));
  await page.screenshot({path:'.test-artifacts/ownership-office-reconnected.png'});
  console.log('PASS: external work, idle ownership waiting, same-thread recovery, no model turn or forced release');
 }finally{if(app)await app.close();for(const socket of sockets)socket.destroy();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
