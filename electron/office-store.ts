import { closeSync, openSync, renameSync, writevSync } from 'node:fs';
import { open, unlink } from 'node:fs/promises';
import type { Handoff, Member, Message, OfficeState } from './types';

const comma = Buffer.from(',');
const closeObject = Buffer.from('}');
const closeArray = Buffer.from(']');
const handoffField = Buffer.from(',"handoff":');
const previousField = Buffer.from(',"previousHandoff":');
const nullValue = Buffer.from('null');
const json = (value: unknown) => Buffer.from(JSON.stringify(value));

export function sameFields<T extends object>(a: T, b: T): boolean {
  const keys = Object.keys(a) as (keyof T)[];
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && a[key] === b[key]);
}

// Limit iovecs per write and account for short writes on any filesystem.
function* vectors(parts: Buffer[]): Generator<Buffer[], void, number> {
  let index = 0, offset = 0;
  while (index < parts.length) {
    const batch = parts.slice(index, index + 512);
    if (offset) batch[0] = batch[0].subarray(offset);
    let written = yield batch;
    if (written <= 0) throw new Error('사무실 저장 파일에 데이터를 쓰지 못했습니다.');
    while (index < parts.length && written >= parts[index].length - offset) {
      written -= parts[index].length - offset;
      index++;
      offset = 0;
    }
    offset += written;
  }
}

export class OfficeStore {
  private readonly records = new WeakMap<Message | Handoff, { fields: Message | Handoff; bytes: Buffer }>();
  private timer?: NodeJS.Timeout;
  private writing = false;
  private dirty = false;
  private generation = 0;
  private failures = 0;

  constructor(private readonly file: string, private readonly state: () => OfficeState) {}

  private encodeRecord(record: Message | Handoff) {
    const cached = this.records.get(record);
    if (cached && sameFields(cached.fields, record)) return cached.bytes;
    const bytes = json(record);
    this.records.set(record, { fields: { ...record }, bytes });
    return bytes;
  }

  private encode() {
    const { members, archives, ...other } = this.state();
    const parts: Buffer[] = [Buffer.from(JSON.stringify(other).slice(0, -1))];
    const roster = (name: string, people: Member[]) => {
      parts.push(Buffer.from(`,"${name}":[`));
      for (const [index, member] of people.entries()) {
        if (index) parts.push(comma);
        const { messages, handoff, previousHandoff, ...details } = member;
        parts.push(Buffer.from(JSON.stringify(details).slice(0, -1) + ',"messages":['));
        for (const [index, message] of messages.entries()) {
          if (index) parts.push(comma);
          parts.push(this.encodeRecord(message));
        }
        parts.push(closeArray);
        if (handoff !== undefined) parts.push(handoffField, handoff ? this.encodeRecord(handoff) : nullValue);
        if (previousHandoff !== undefined) parts.push(previousField, previousHandoff ? this.encodeRecord(previousHandoff) : nullValue);
        parts.push(closeObject);
      }
      parts.push(closeArray);
    };
    roster('members', members);
    roster('archives', archives);
    parts.push(closeObject);
    return parts;
  }

  save() {
    ++this.generation;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    const parts = this.encode();
    const temp = this.file + '.tmp';
    const fd = openSync(temp, 'w', 0o600);
    try {
      const chunks = vectors(parts);
      for (let batch = chunks.next(); !batch.done; ) batch = chunks.next(writevSync(fd, batch.value));
    } finally {
      closeSync(fd);
    }
    renameSync(temp, this.file);
    this.dirty = false;
    this.failures = 0;
  }

  checkpoint() {
    this.dirty = true;
    if (this.timer || this.writing) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.writeCheckpoint();
    }, this.failures ? 2000 : 650);
    this.timer.unref();
  }

  private async writeCheckpoint() {
    this.writing = true;
    this.dirty = false;
    const generation = this.generation;
    const temp = this.file + '.checkpoint.tmp';
    try {
      const parts = this.encode();
      const fd = await open(temp, 'w', 0o600);
      try {
        const chunks = vectors(parts);
        for (let batch = chunks.next(); !batch.done; ) batch = chunks.next((await fd.writev(batch.value)).bytesWritten);
      } finally {
        await fd.close();
      }
      // Commit synchronously after this check so a newer explicit save always wins.
      if (generation === this.generation) {
        renameSync(temp, this.file);
        this.failures = 0;
      } else await unlink(temp);
    } catch (error) {
      await unlink(temp).catch(() => {});
      console.error('사무실 진행 기록 저장 오류:', error);
      if (generation === this.generation && ++this.failures === 1) this.dirty = true;
    } finally {
      this.writing = false;
      if (this.dirty) this.checkpoint();
    }
  }
}
