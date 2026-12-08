import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialLoungeCompletions,loungeCompletion,sortLoungeCompletions,upgradeLoungeCompletions} from './lounge';
import type {OfficeState,Member,LoungeCompletion} from './types';
const now=Date.parse('2026-11-19T16:00:00Z');
const member:Member={id:'worker',name:'담당자',departmentId:'a',role:'개발',position:'developer',seat:0,color:0,generation:1,status:'idle',model:'test',access:'project',instructionCount:0,createdAt:0,messages:[]};
test('lounge imports dated completed records across active, common, archived and team members without treating failed work as complete',()=>{
 const log=(id:string,finishedAt=now)=>({id,request:'구현 '+id,startedAt:finishedAt-100,status:'completed' as const,finishedAt,items:['완료했습니다.']});
 const state:OfficeState={version:1,departments:[],activities:[],members:[{...member,workLogs:[log('today'),log('yesterday',Date.parse('2026-11-19T14:59Z')),{...log('failed'),status:'failed'},{...log('interrupted'),status:'interrupted'},{...log('attention'),items:['핵심 기능 미완료']}]}],archives:[{...member,id:'old',archivedAt:now,workLogs:[log('archived')]}],teamRuns:[{id:'team',departmentId:'b',managerId:'manager',managerName:'이전 팀장',members:[{id:'past-worker',name:'이전 팀원',role:'개발'}],request:'팀 목표',status:'completed',startedAt:now-1000,finishedAt:now,todoText:'',tasks:[],events:[{at:now,kind:'완료 보고 접수',memberId:'past-worker',text:'서버 작업을 마쳤습니다.'},{at:now,kind:'전달·실행 오류',memberId:'worker',text:'오류'}]}]};
 const items=initialLoungeCompletions(state,now);
 assert.equal(items.length,4);assert.deepEqual(new Set(items.map(i=>i.memberName)),new Set(['담당자','이전 팀원','이전 팀장']));assert.ok(items.some(i=>i.memberId==='old'));assert.ok(items.every(i=>i.summary.length<=64));
 assert.ok(!items.some(i=>/failed|interrupted|attention|yesterday/.test(i.summary)));assert.equal(state.members[0].workLogs!.length,5);
});
test('unacknowledged lounge entries stay visible across the Seoul day boundary in newest-first order',()=>{
 const midnight=Date.parse('2026-11-19T15:00Z');
 const items=[midnight-1,midnight,midnight+1].map((at,i)=>({id:String(i),at,memberId:'a',memberName:'직원',departmentId:'d',departmentName:'개발',summary:'완료',source:'personal' as const}));
 assert.deepEqual(sortLoungeCompletions(items).map(i=>i.id),['2','1','0']);
 assert.deepEqual(items.map(i=>i.id),['0','1','2']);
});

test('older pending rows recover actual results and the correct attempt in archived conversations',()=>{
 const archived:Member={...member,archivedAt:100,messages:[
   {id:'personal-prompt',role:'user',text:'공유하지 않을 긴 요청 원문',at:11},
   {id:'first-attempt',role:'user',kind:'team',text:'검색 작업',at:31},
   {id:'second-attempt',role:'user',kind:'team',text:'검색 작업\n\n<office_team_channel>\n',at:51},
   {id:'follow-up',role:'user',kind:'team',text:'팀장 답변: 도움말',at:54},
 ],workLogs:[{id:'log',request:'공유하지 않을 긴 요청 원문',startedAt:10,finishedAt:20,status:'completed',items:['오래된 결제 오류를 수정했습니다.']}]};
 const manager:Member={...member,id:'manager',messages:[
   {id:'manager-open',role:'user',kind:'team',text:'[팀장 업무 조율]\n이번 전달:\n팀 업무를 시작합니다.',at:26},
   {id:'manager-report',role:'user',kind:'team',text:'[팀장 업무 조율]\n이번 전달:\n최종 보고를 검토해 주세요.',at:68},
 ]};
 const state:OfficeState={version:1,departments:[],activities:[],members:[manager],archives:[archived],teamRuns:[{
   id:'run',departmentId:member.departmentId,managerId:manager.id,managerName:manager.name,members:[],request:'비공개 팀 지시',status:'completed',startedAt:25,finishedAt:70,todoText:'',managerReport:'검색 수정과 검증 결과를 집계했습니다.',
   tasks:[{id:'task',memberId:member.id,title:'검색 지시 제목',instruction:'검색 작업',line:-1,dependsOn:[],files:[],status:'completed',attempts:2}],
   events:[{at:30,kind:'업무 배정·지시',text:'검색 작업',taskId:'task',memberId:member.id},
     {at:50,kind:'업무 배정·지시',text:'검색 작업',taskId:'task',memberId:member.id},
     {at:60,kind:'완료 보고 접수',text:'검색 필터 조건을 수정했습니다.',taskId:'task',memberId:member.id}],
 }]};
 const oldRow = (id:string,at:number,source:LoungeCompletion['source'],summary:string,person=archived):LoungeCompletion =>
   ({id,at,memberId:person.id,memberName:person.name,departmentId:person.departmentId,departmentName:'개발',source,summary});
 const items = [oldRow('old-personal',21,'personal','공유하지 않을 긴 요청 원문'),oldRow('old-team',65,'team','검색 지시 제목'),
   oldRow('old-manager',71,'manager','팀 조율 · 비공개 팀 지시',manager),oldRow('unknown',100,'personal','기록 없는 요청')];
 const upgraded = upgradeLoungeCompletions(state,items);
 assert.deepEqual(upgraded.map(item=>[item.summary,item.messageId]),[
   ['오래된 결제 오류를 수정했습니다.','personal-prompt'],['검색 필터 조건을 수정했습니다.','second-attempt'],
   ['검색 수정과 검증 결과를 집계했습니다.','manager-open'],['업무 완료',null],
 ]);
 assert.deepEqual(upgradeLoungeCompletions(state,upgraded),upgraded);
 const report = loungeCompletion(state,archived,'new',100,'## 작업 완료\n- 적용했습니다.\n- 검색 필터를 수정했습니다. 추가 점검은 마쳤습니다.\n```sh\n명령 전문\n```','personal','personal-prompt');
 assert.equal(report.summary,'검색 필터를 수정했습니다.');
 assert.equal(report.messageId,'personal-prompt');
 const saved = {...report, summary:'검색 필터를 수정했습니다. · 회귀 테스트를 통과했습니다.'};
 assert.deepEqual(upgradeLoungeCompletions(state,[saved]),[report]);
 const combined = loungeCompletion(state,archived,'combined',100,'회계사 · 재무 담당자 역할을 추가했습니다. 역할 화면을 검증했습니다.','personal');
 assert.equal(combined.summary,'회계사 · 재무 담당자 역할을 추가했습니다.');
 const longReport = loungeCompletion(state,archived,'long',100,'대시보드 데이터 접근성을 개선하고 '.repeat(8),'personal');
 assert.equal(longReport.summary.length,64);
 assert.match(longReport.summary,/…$/);
});
