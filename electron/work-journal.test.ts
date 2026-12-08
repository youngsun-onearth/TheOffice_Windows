import {test} from 'node:test';
import assert from 'node:assert/strict';
import {journalLine,journalResult,finishJournal,journalPrompt} from './work-journal';
test('journal summaries remove markdown noise and keep three short unique lines',()=>{
  const result=journalResult('# 완료\n- **화면 수정**\n- [검증 통과](https://example.com)\n- 화면 수정\n```ts\nsecret code\n```\n추가 설명');
  assert.deepEqual(result,['완료','화면 수정','검증 통과']);
  assert.equal(journalLine('x'.repeat(400)).length,150);
});

test('compact journals retain at most two short result lines',()=>{
  const log: import('./types').WorkLog={id:'erin',request:'요약',startedAt:1,status:'running',items:[]};
  finishJournal(log,'가'.repeat(140)+'\n둘째 결과\n셋째 결과',undefined,true);
  assert.equal(log.items.length,2);
  assert.equal(log.items[0].length,100);
});

test('journal prompt preserves stored text and recovers only an unambiguous original for legacy logs',()=>{
  const text='# 사용자 원문\n\n'+ '상세 요구사항을 유지합니다. '.repeat(25)+'\n마지막 조건';
  const log:import('./types').WorkLog={id:'log',request:journalLine(text),startedAt:100,finishedAt:200,status:'completed',items:[]};
  const message=(at:number,kind?:string)=>({id:String(at)+kind,role:'user' as const,text,at,kind});
  assert.equal(journalPrompt({...log,prompt:text},[]),text);
  assert.equal(journalPrompt(log,[message(90),message(120,'user-answer'),message(130,'team'),message(140),message(210)]),text);
  assert.equal(journalPrompt(log,[message(140),message(150)]),undefined);
  assert.equal(journalPrompt(log,[]),undefined);
  assert.equal(journalPrompt({...log,prompt:''},[message(140)]),'');
  assert.equal(journalPrompt({...log,request:'다른 요약'},[message(140)]),undefined);
});
