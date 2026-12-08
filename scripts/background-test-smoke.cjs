const {_electron:electron}=require('./test-electron.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
(async()=>{
 const root=fs.mkdtempSync(path.join(process.cwd(),'.test-artifacts/background-ui-')),data=path.join(root,'data'),project=path.join(root,'project'),stub=path.join(root,'codex-stub');
 fs.mkdirSync(data);fs.mkdirSync(project);
 fs.writeFileSync(stub,`#!/usr/bin/env node
const send=m=>process.stdout.write(JSON.stringify(m)+'\\n');require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.id===undefined)return;let result={};if(m.method==='model/list')result={data:[{id:'test',model:'test',displayName:'Test',isDefault:true}],nextCursor:null};if(m.method==='account/read')result={account:{type:'chatgpt',email:'isolated@test'}};send({id:m.id,result});});`,{mode:0o755});
 fs.writeFileSync(path.join(data,'office.json'),JSON.stringify({version:1,departments:[],members:[],archives:[],activities:[],officeProject:project,codexPath:stub}));
 const env={...process.env,PIXEL_OFFICE_DATA:data,PIXEL_OFFICE_DESKTOP_IPC:path.join(root,'none.sock')};delete env.ELECTRON_RUN_AS_NODE;
 const samples=[],pids=[];let monitor,application;
 try{
  if(process.platform==='darwin'){
   monitor=spawn('/usr/bin/osascript',['-l','JavaScript','-e',`ObjC.import('AppKit');ObjC.import('Foundation');while(true){console.log('FOCUS:'+Number($.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier));$.NSThread.sleepForTimeInterval(0.02);}`],{stdio:['ignore','pipe','pipe']});
   let pending='';const collect=chunk=>{pending+=chunk.toString();const lines=pending.split('\n');pending=lines.pop();for(const line of lines){const match=line.match(/^FOCUS:(\d+)$/);if(match)samples.push(Number(match[1]));}};
   monitor.stdout.on('data',collect);monitor.stderr.on('data',collect);
   for(let i=0;i<100&&!samples.length;i++)await new Promise(resolve=>setTimeout(resolve,25));
   assert.ok(samples.length,'OS focus monitor did not start');
  }
  for(let launch=0;launch<2;launch++){
   application=await electron.launch({executablePath:process.env.OFFICE_TEST_APP,args:process.env.OFFICE_TEST_APP?[]:['.'],env});pids.push(application.process().pid);
   const page=await application.firstWindow();
   let windowState=await application.evaluate(({app,BrowserWindow})=>({active:process.platform==='darwin'?app.isActive():false,windows:BrowserWindow.getAllWindows().map(w=>({visible:w.isVisible(),focused:w.isFocused(),focusable:w.isFocusable()}))}));
   assert.equal(windowState.active,false);assert.deepEqual(windowState.windows,[{visible:false,focused:false,focusable:false}]);
   const department=await page.evaluate(({project,launch})=>window.office.createDepartment('백그라운드 검증 '+launch,project),{project,launch});
   await page.locator('.department-item').filter({hasText:'백그라운드 검증'}).last().click();
   await page.getByRole('button',{name:'경리 지침 열기',exact:true}).click();
   await page.getByRole('textbox',{name:'경리 지침 내용',exact:true}).fill('테스트 입력');
   await page.getByRole('textbox',{name:'경리 지침 내용',exact:true}).press('End');
   await page.waitForTimeout(250);await page.screenshot({path:path.join(root,`hidden-${launch}.png`)});
   assert.ok(fs.statSync(path.join(root,`hidden-${launch}.png`)).size>20000,'hidden window did not render');
   await application.evaluate(({app,BrowserWindow})=>{app.emit('activate');app.emit('second-instance');const w=BrowserWindow.getAllWindows()[0];w.setSize(800,800);});
   await page.waitForTimeout(300);
   windowState=await application.evaluate(({app,BrowserWindow})=>({active:process.platform==='darwin'?app.isActive():false,focused:BrowserWindow.getAllWindows().some(w=>w.isFocused()),visible:BrowserWindow.getAllWindows().some(w=>w.isVisible())}));
   assert.deepEqual(windowState,{active:false,focused:false,visible:false});assert.ok(department.id);
   await application.close();application=undefined;
  }
  if(process.platform==='darwin'){assert.ok(samples.length>20);assert.ok(!samples.some(pid=>pids.includes(pid)),`test app became frontmost: ${pids}`);}
  console.log(`PASS: repeated isolated launches, hidden rendering/screenshots, keyboard input, resize and activate/second-instance protection; ${samples.length} OS focus samples, no test app foreground activation`);
 }finally{if(application)await application.close();if(monitor){const closed=new Promise(resolve=>monitor.once('close',resolve));monitor.kill();await closed;}}
})().catch(error=>{console.error(error);process.exitCode=1;});
