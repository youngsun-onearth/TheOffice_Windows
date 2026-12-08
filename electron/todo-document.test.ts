import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseTodoDocument, updateTodoTasks } from './todo-document';
import { parseTeamPlan, todoItems } from './team-protocol';
const example=readFileSync(path.join(__dirname,'fixtures','heading-todo-example.md'),'utf8');
const plan=()=>({tasks:todoItems(example).map(item=>({id:item.id,memberId:'a',instruction:'목표와 완료 조건을 확인하고 구현·검증',dependsOn:[],files:['*']}))});
test('the supplied UNIVERSE document contains five heading tasks and no metadata subtasks',()=>{
  const items=todoItems(example);
  assert.equal(items.length,5);assert.deepEqual(items.map(i=>i.id),['TODO-001','TODO-002','TODO-003','TODO-004','TODO-005']);
  assert.equal(items[0].goal,'점프할 때 방향키를 눌러도 몸이 떨리지 않고 이동한다.');
  assert.match(items[0].completionCriteria!,/중력/);
  assert.equal(items[2].completed,false,'explicit 대기 status takes precedence over a stray metadata checkbox');
  const tasks=parseTeamPlan(JSON.stringify(plan()),example,['a']);
  assert.deepEqual(tasks[4].dependsOn,['TODO-001','TODO-002','TODO-003','TODO-004']);
});
test('status, assignee and verification fill the original heading blocks without changing goals or dependencies',()=>{
  const tasks=parseTeamPlan(JSON.stringify(plan()),example,['a']);
  let updated=updateTodoTasks(example,tasks,()=> '개발 담당');
  assert.equal((updated.match(/- 담당자: 개발 담당/g)||[]).length,5);
  tasks[0].status='completed';tasks[0].verification='관련 회귀 테스트 통과 / 팀장 검토 완료';
  updated=updateTodoTasks(updated,[tasks[0]],()=> '개발 담당');
  const before=parseTodoDocument(example),after=parseTodoDocument(updated);
  assert.equal(after.length,5);assert.equal(todoItems(updated).length,4);
  assert.equal(after[0].sourceStatus,'완료');assert.match(after[0].verification!,/회귀 테스트/);
  for(let i=0;i<5;i++){assert.equal(after[i].goal,before[i].goal);assert.equal(after[i].completionCriteria,before[i].completionCriteria);assert.deepEqual(after[i].declaredDependencies,before[i].declaredDependencies);}
  assert.doesNotMatch(updated,/- \[x\] 상태/);
});
test('completed source prerequisites are satisfied and unknown or cyclic dependencies are rejected',()=>{
  const todo='# TODO-001 — 준비\n- 상태: 완료\n# TODO-002 — 구현\n- 상태: 대기\n- 선행 작업: TODO-001\n';
  const task={id:'TODO-002',memberId:'a',instruction:'구현',dependsOn:['TODO-001'],files:['*']};
  assert.deepEqual(parseTeamPlan(JSON.stringify({tasks:[task]}),todo,['a'])[0].dependsOn,[]);
  assert.throws(()=>parseTodoDocument(todo.replace('TODO-001\n','TODO-999\n')),/찾을 수/);
  assert.throws(()=>parseTodoDocument('# TODO-001 — A\n- 선행 작업: TODO-002\n# TODO-002 — B\n- 선행 작업: TODO-001\n'),/순환/);
});
test('one top-level heading is one task; nested headings and fenced examples never create more tasks',()=>{
  const text='# 단일 업무\n- 목표: 구현\n## 참고\n- 항목 하나\n- 항목 둘\n```md\n# 가짜 업무\n- 상태: 완료\n```\n';
  assert.equal(todoItems(text).length,1);
  assert.equal(todoItems('- [ ] A\n- [x] B\n- C').length,2);
  assert.throws(()=>parseTodoDocument('# TODO-001 — A\n# TODO-001 — B\n'),/중복/);
});

test('repeated synchronization keeps one checkbox and preserves CRLF heading documents',()=>{
  const tasks=parseTeamPlan(JSON.stringify({tasks:[{id:'T1',memberId:'a',instruction:'A',dependsOn:[],files:['*']}]}),'- [ ] A\n',['a']);
  tasks[0].status='completed';
  const once=updateTodoTasks('- [ ] A\n',tasks,()=> '담당');
  assert.equal(updateTodoTasks(once,tasks,()=> '담당'),once);
  const doc='# TODO-001 — 업무\r\n- 상태: 대기\r\n- 목표: 보존\r\n';
  const heading=parseTeamPlan(JSON.stringify({tasks:[{id:'TODO-001',memberId:'a',instruction:'구현',dependsOn:[],files:['*']}]}),doc,['a']);
  const result=updateTodoTasks(doc,heading,()=> '담당');
  assert.equal(result.replace(/\r\n/g,'').includes('\n'),false);
  assert.match(result,/- 목표: 보존\r\n/);
});
