import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, watch } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { OfficeStore } from './office-store';
import { ConversationFeed } from './office-view';
import type { Message, OfficeState } from './types';

const message = (id: string, text: string): Message => ({ id, text, role: 'assistant', at: 1 });

test('conversation feed sends changed rows, supports replacement, and ignores an obsolete close', () => {
  const feed = new ConversationFeed();
  const first = message('first', '기존 기록');
  const next = message('next', '응답 수신 중');
  const messages = [first, next];
  assert.deepEqual(feed.open('active', 1, messages), messages);
  next.text = '수신 완료';
  assert.equal(feed.update(() => messages, new Set(['other'])), undefined);
  assert.deepEqual(feed.update(() => messages, new Set(['active'])), {
    token: 1, revision: 1, length: 2, entries: [{ index: 1, message: next }],
  });
  assert.equal(feed.update(() => messages), undefined);

  const archive = [message('archive', '이전 팀원 기록')];
  feed.open('archived', 2, archive);
  feed.close(1);
  assert.deepEqual(feed.update(id => {
    assert.equal(id, 'archived');
    return [];
  }), { token: 2, revision: 1, length: 0, entries: [] });
  feed.close(2);
  assert.equal(feed.update(() => archive), undefined);
});

test('a newer explicit save takes precedence over an in-flight conversation checkpoint', async t => {
  const root = path.resolve('.test-artifacts');
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(path.join(root, 'store-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'office.json');
  const messages = Array.from({ length: 1500 }, (_, index) => message(String(index), '기존 기록'.repeat(700)));
  const state = {
    version: 1, departments: [], activities: [], archives: [],
    members: [{ id: 'member', messages, handoff: { text: '인수인계 원문', path: 'original.md' } }],
  } as OfficeState;
  const store = new OfficeStore(file, () => state);
  store.save();
  const read = () => JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(read(), state);

  messages.at(-1)!.text = '진행 중';
  const touched = new Promise<void>((resolve, reject) => {
    const timeout = globalThis.setTimeout(() => { watcher.close(); reject(new Error('checkpoint did not start')); }, 2500);
    const watcher = watch(dir, (_event, name) => {
      if (name !== 'office.json.checkpoint.tmp') return;
      globalThis.clearTimeout(timeout);
      watcher.close();
      resolve();
    });
  });
  store.checkpoint();
  await touched;
  messages.at(-1)!.text = '최종 응답';
  state.members[0].handoff!.text = '갱신된 인수인계 원문';
  store.save();
  await setTimeout(150);
  assert.deepEqual(read(), state);
});
