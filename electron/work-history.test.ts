import {test} from 'node:test';
import assert from 'node:assert/strict';
import {memberWorkHistory,rosterWorkHistory} from './work-history';
import type {Member,TeamRun} from './types';
const member:Member={id:'a',departmentId:'d',name:'담당자',role:'개발',seat:0,color:0,position:'developer',model:'test',access:'project',generation:1,status:'idle',createdAt:0,instructionCount:0,messages:[]};
const run:TeamRun={id:'run',departmentId:'d',managerId:'manager',managerName:'팀장',members:[],request:'목표',status:'completed',startedAt:10,finishedAt:90,todoText:'',tasks:[],events:[]};
test('work history combines personal records and legacy requests without duplicate requests or internal turns',()=>{
 const m:Member={...member,workLogs:[{id:'log',prompt:'구현 요청',request:'구현 요청',status:'completed',startedAt:10,finishedAt:30,items:['완료 내용']}],messages:[{id:'old',role:'user',text:'과거 원문',at:1},{id:'normal',role:'user',text:'구현 요청',at:15},{id:'team',role:'user',text:'팀장 지시',kind:'team',at:35},{id:'answer',role:'user',text:'대표 답변',kind:'user-answer',at:40},{id:'system',role:'system',text:'시스템 안내',at:50}]};
 const before=JSON.stringify(m),history=memberWorkHistory(m,[]);
 assert.deepEqual(history.map(i=>[i.title,i.status,i.source]),[['구현 요청','완료','personal'],['과거 원문','대화 기록','conversation']]);
 assert.equal(history[0].result,'완료 내용');assert.equal(JSON.stringify(m),before);
});
test('team history preserves previous assignees after reassignment and distinguishes reports from verification',()=>{
 const task={id:'task',title:'서버 개선',line:-1,memberId:'b',instruction:'수정',dependsOn:[],files:[],status:'completed' as const,attempts:2,report:'다른 담당자 보고'};
 const team:TeamRun={...run,tasks:[task],events:[{at:20,kind:'업무 배정·지시',taskId:'task',memberId:'a',text:'서버 개선 지시'},{at:25,kind:'전달·실행 오류',taskId:'task',memberId:'a',text:'환경 오류'},{at:30,kind:'업무 배정·지시',taskId:'task',memberId:'b',text:'재배정'},{at:35,kind:'완료 보고 접수',taskId:'task',memberId:'b',text:'수정 보고'}]};
 const a=memberWorkHistory(member,[team]),b=memberWorkHistory({...member,id:'b'},[team]);
 assert.equal(a.length,1);assert.equal(a[0].status,'오류');assert.equal(a[0].result,'환경 오류');assert.equal(b.length,1);assert.equal(b[0].status,'보고 완료');assert.equal(b[0].result,'수정 보고');
 assert.equal(memberWorkHistory({...member,id:'replacement'},[team]).length,0);
 assert.equal(memberWorkHistory({...member,id:'manager'},[team])[0].source,'manager');
 const retry:TeamRun={...team,tasks:[{...task,memberId:'a',report:'재시도 성공 보고'}],events:[...team.events.filter(e=>e.memberId==='a'),{at:40,kind:'업무 배정·지시',taskId:'task',memberId:'a',text:'재시도'},{at:45,kind:'완료 보고 접수',taskId:'task',memberId:'a',text:'재시도 성공 보고'}]};
 const retried=memberWorkHistory(member,[retry]);assert.equal(retried.length,1);assert.equal(retried[0].status,'보고 완료');assert.equal(retried[0].result,'재시도 성공 보고');
});
test('old team tasks remain visible without event records and roster history is bounded without dropping stored history',()=>{
 const m:Member={...member,workLogs:Array.from({length:20},(_,i)=>({id:String(i),request:'기능 '+i+' '+ '상세 '.repeat(80),startedAt:100+i,finishedAt:200+i,status:'completed',items:['결과 '.repeat(80)]}))};
 const old:TeamRun={...run,tasks:[{id:'old',title:'기존 업무',line:-1,memberId:'a',instruction:'예전 지시',dependsOn:[],files:[],status:'blocked',attempts:3,reason:'검증 차단'}]};
 const roster=rosterWorkHistory(m,[old]);
 assert.equal(roster.workHistoryTotal,21);assert.equal(roster.workHistory.length,12);assert.ok(roster.workHistory.every(i=>i.title.length<=80&&(i.result||'').length<=100));
 const all=memberWorkHistory(m,[old]);assert.equal(all.at(-1)?.title,'기존 업무');assert.equal(all.at(-1)?.status,'보류');assert.equal(all.at(-1)?.result,'검증 차단');assert.equal(m.workLogs?.length,20);
});
