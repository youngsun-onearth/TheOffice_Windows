import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needsWorkAttention, pendingWorkResult, departmentWorkCounts } from './work-results';
import type { Member, WorkResult } from './types';

test('final results flag explicit unresolved work and ignore resolved issues and code examples', () => {
  for (const answer of [
    '구현 완료. 남은 문제는 없습니다.',
    '미검증 항목은 없습니다. 오류 없이 완료했습니다.',
    '확인 필요 없음',
    '추가 확인이 필요하지 않습니다.',
    '남은 문제: 없음',
    '테스트 실패 없음',
    '```text\n미완료\n```\n검증했습니다.',
    'Completed without errors. No remaining issues.',
  ]) assert.equal(needsWorkAttention(answer), false, answer);
  for (const answer of [
    '구현은 완료했습니다. 브라우저 검증은 미완료입니다.',
    '검증 차단으로 사용자 확인이 필요합니다.',
    '확인 필요',
    '확인 필요 사항을 아래에 적었습니다.',
    '남은 문제: 실제 화면에서 버튼 동작을 확인해야 합니다.',
    '회귀 테스트는 실패했습니다.',
    '작업을 중단했습니다.',
    'Unverified browser behavior remains.',
  ]) assert.equal(needsWorkAttention(answer), true, answer);
});

test('attention results retain priority and department counts track members with unread results', () => {
  const result = (id: string, kind: WorkResult['kind']): WorkResult => ({id, kind, at: 1, summary: id});
  const members = [
    {status: 'working', workResults: []},
    {status: 'idle', workResults: [result('a','completed'), result('b','completed')]},
    {status: 'error', workResults: [result('c','attention'), result('d','completed')]},
    {status: 'question'},
    {status: 'idle'},
  ] as Member[];
  assert.equal(pendingWorkResult(members[2]), 'attention');
  assert.deepEqual(departmentWorkCounts(members), {running: 2, completed: 1, attention: 1});
  members[2].workResults = [];
  assert.equal(pendingWorkResult(members[2]), undefined);
  assert.deepEqual(departmentWorkCounts(members), {running: 2, completed: 1, attention: 0});
});
