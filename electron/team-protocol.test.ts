import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filesConflict, parseTeamPlan, parseTeamReview, todoItems, weeklyRemaining } from './team-protocol';
const todo='업무\n- [ ] 화면\n- [x] 완료\n- API\n';
const good={tasks:[{id:'T2',memberId:'a',instruction:'화면 구현과 검증',dependsOn:[],files:['ui.ts']},{id:'T4',memberId:'b',instruction:'API 구현과 검증',dependsOn:['T2'],files:['api.ts']}]};
test('team plan covers incomplete items exactly and rejects invalid assignees and cyclic dependencies',()=>{
  assert.deepEqual(todoItems(todo).map(i=>i.id),['T2','T4']);
  assert.equal(parseTeamPlan(JSON.stringify(good),todo,['a','b']).length,2);
  for(const mutate of [
    (p:any)=>p.tasks.pop(),
    (p:any)=>p.tasks[1].memberId='foreign',
    (p:any)=>p.tasks[0].dependsOn=['T4'],
    (p:any)=>p.tasks[1].id='T2',
    (p:any)=>p.tasks[1].dependsOn=['missing'],
  ]){const p=structuredClone(good);mutate(p);assert.throws(()=>parseTeamPlan(JSON.stringify(p),todo,['a','b']));}
  assert.equal(filesConflict(['src/'],['./src/a.ts']),true);
  assert.equal(filesConflict(['*'],['b.ts']),true);
  assert.equal(filesConflict(['ui.ts'],['api.ts']),false);
});
test('team budget requires a current unexpired weekly window',()=>{
  const now=Date.now();const usage:any={status:'available',updatedAt:now,buckets:[{id:'codex',primary:{durationMinutes:10080,remainingPercent:40,resetsAt:now+10000}}]};
  assert.equal(weeklyRemaining(usage,now),40);
  assert.equal(weeklyRemaining({...usage,status:'stale'},now),null);
  assert.equal(weeklyRemaining({...usage,updatedAt:now-150001},now),null);
  usage.buckets[0].primary.durationMinutes=300;assert.equal(weeklyRemaining(usage,now),null);
});

test('review decisions distinguish blocking from actionable retries and never recycle an old instruction',()=>{
  assert.equal(parseTeamReview(JSON.stringify({decision:'blocked',summary:'시각 검증 차단',blockedReason:'브라우저 호스트 복구 필요'})).decision,'blocked');
  assert.equal(parseTeamReview(JSON.stringify({accepted:false,summary:'추가 재작업을 배정하지 않습니다.'})).decision,'blocked');
  assert.equal(parseTeamReview(JSON.stringify({decision:'retry',summary:'검증 누락'})).decision,'blocked');
  assert.equal(parseTeamReview(JSON.stringify({decision:'retry',summary:'테스트 보완',instruction:'누락한 회귀 테스트를 추가하세요.'})).decision,'retry');
  assert.equal(parseTeamReview(JSON.stringify({accepted:true,summary:'검증됨'})).decision,'completed');
});
