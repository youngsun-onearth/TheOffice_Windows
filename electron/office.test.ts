import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  realpathSync,
  unlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Office } from "./office";
import {deskBlockNames} from './desk-blocks';
import type { WorkLog } from './types';

class FakeCodex extends EventEmitter {
  requests: { method: string; params: any }[] = [];
  responses: { id: number | string; result: any }[] = [];
  failHandoff = false;
  hold = false;
  nextThread = 0;
  nextTurn = 0;
  handoffText = "# 인수인계\n완료: README 정리\n다음: 테스트 추가";
  respond(id: number | string, result: any) {
    this.responses.push({ id, result });
  }
  async request(method: string, params: any): Promise<any> {
    this.requests.push({ method, params });
    if (method === "model/list")
      return {
        data: [
          { id: "one", model: "one", displayName: "One", isDefault: true,
            defaultReasoningEffort: "medium",
            supportedReasoningEfforts: ["medium", "high"].map(reasoningEffort => ({reasoningEffort, description: reasoningEffort})) },
          { id: "two", model: "two", displayName: "Two",
            defaultReasoningEffort: "low",
            supportedReasoningEfforts: ["low", "high"].map(reasoningEffort => ({reasoningEffort, description: reasoningEffort})) },
        ],
        nextCursor: null,
      };
    if (method === "account/read")
      return { account: { type: "chatgpt", email: "test@local" } };
    if (method === "thread/start")
      return { thread: { id: `thread-${++this.nextThread}` } };
    if (method === "thread/resume") return { thread: { id: params.threadId } };
    if (method === "turn/start") {
      if (this.failHandoff && params.input[0].text.startsWith("다음 세션"))
        throw new Error("summary unavailable");
      const turn = { id: `turn-${++this.nextTurn}` };
      if (!this.hold)
        setImmediate(() =>
          this.complete(
            params.threadId,
            turn.id,
            params.input[0].text.startsWith("다음 세션")
              ? this.handoffText
              : "확인했습니다.",
          ),
        );
      return { turn };
    }
    if (method === "turn/interrupt") {
      setImmediate(() =>
        this.emit("notification", {
          method: "turn/completed",
          params: {
            threadId: params.threadId,
            turn: { id: params.turnId, status: "interrupted" },
          },
        }),
      );
      return {};
    }
    return {};
  }
  complete(threadId: string, turnId: string, text: string) {
    const itemId = `item-${turnId}`;
    this.emit("notification", {
      method: "item/agentMessage/delta",
      params: { threadId, turnId, itemId, delta: text },
    });
    this.emit("notification", {
      method: "item/completed",
      params: {
        threadId,
        turnId,
        item: { id: itemId, type: "agentMessage", text },
      },
    });
    this.emit("notification", {
      method: "turn/completed",
      params: { threadId, turn: { id: turnId, status: "completed" } },
    });
  }
}
async function fixture() {
  const dir = mkdtempSync(path.join(tmpdir(), "pixel-office-test-"));
  const project = path.join(dir, "project");
  mkdirSync(project);
  const transport = new FakeCodex();
  const office = new Office(path.join(dir, "data"), transport, async () => {}, project);
  await office.connectInfo("/fake/codex");
  const d = office.createDepartment("제품 개발", project);
  const m = office.hire(d.id, "하늘", "개발자", "one");
  return { office, transport, d, m, project, dir };
}
test('desk island names are department-scoped even for a shared project and persist with conflict protection',async()=>{
  const {office,transport,d,m,dir,project}=await fixture(),other=office.createDepartment('같은 프로젝트의 다른 부서',project),blank=deskBlockNames();
  const first={...blank,'central-west':'프론트엔드','central-east':'백엔드'};
  const second={...blank,'south-center':'디자인'};
  const before=JSON.stringify(m),calls=transport.requests.length;
  office.setDeskBlockNames(d.id,first,blank);office.setDeskBlockNames(other.id,second,blank);
  assert.deepEqual(d.deskBlockNames,first);assert.deepEqual(other.deskBlockNames,second);
  assert.throws(()=>office.setDeskBlockNames(d.id,{...first,'central-east':'덮어쓰기'},blank),/변경되었습니다/);
  assert.throws(()=>office.setDeskBlockNames(d.id,{...first,'central-east':'가'.repeat(21)},first),/20자/);
  assert.deepEqual(d.deskBlockNames,first);assert.equal(JSON.stringify(m),before);assert.equal(transport.requests.length,calls);
  office.setDeskBlockNames(d.id,{...first,'central-west':''},first);office.save();
  const restored=new Office(path.join(dir,'data'),new FakeCodex(),async()=>{},project);
  assert.deepEqual(restored.department(d.id).deskBlockNames,{...first,'central-west':''});
  assert.deepEqual(restored.department(other.id).deskBlockNames,second);
});
test("departments validate folders; independent workers retain their assigned cwd and model", async () => {
  const { office, transport, d, m, project } = await fixture();
  assert.throws(() => office.createDepartment("잘못된 팀", "/does/not/exist"));
  const second = office.hire(d.id, "노을", "디자이너", "two");
  await Promise.all([
    office.send(m.id, "목록 확인"),
    office.send(second.id, "구조 확인"),
  ]);
  assert.notEqual(m.threadId, second.threadId);
  const turns = transport.requests.filter((r) => r.method === "turn/start");
  assert.deepEqual(
    turns.map((r) => r.params.cwd),
    [d.projectPath, d.projectPath],
  );
  assert.deepEqual(
    turns.map((r) => r.params.model),
    ["one", "two"],
  );
  assert.equal(m.instructionCount, 1);
  assert.equal(
    m.messages.filter((msg) => msg.role === "assistant").length,
    1,
    "deltas and completed events must not duplicate messages",
  );
  assert.throws(() => office.deleteDepartment(d.id));
});
test("teammate access modes govern every turn and remain isolated across independent sessions", async () => {
  const { office, transport, d, m } = await fixture();
  const reader = office.hire(d.id, "검토자", "리뷰", "one", "read-only");
  const full = office.hire(d.id, "개발자", "개발", "one", "full");
  await office.send(m.id, "프로젝트 작업");
  await office.send(reader.id, "검토");
  await office.send(full.id, "전체 접근 작업");
  const turns = transport.requests.filter((r) => r.method === "turn/start");
  assert.equal(turns[0].params.sandboxPolicy.type, "workspaceWrite");
  assert.equal(turns[0].params.approvalPolicy, "on-request");
  assert.equal(turns[1].params.sandboxPolicy.type, "readOnly");
  assert.equal(turns[1].params.approvalPolicy, "never");
  assert.equal(turns[2].params.sandboxPolicy.type, "dangerFullAccess");
  assert.equal(turns[2].params.approvalPolicy, "never");
  office.setAccess(full.id, "read-only");
  await office.send(full.id, "권한 낮춘 뒤 작업");
  assert.equal(
    transport.requests.filter((r) => r.method === "turn/start").at(-1)!.params
      .sandboxPolicy.type,
    "readOnly",
  );
  assert.equal(office.member(m.id).access, "project");
  assert.throws(() => office.setAccess(full.id, "invalid" as any));
  const recovered = new Office(office.dataDir, new FakeCodex());
  assert.equal(recovered.member(full.id).access, "read-only");
});
test("access cannot change mid-turn and read-only approvals cannot grant write access", async () => {
  const { office, transport, m } = await fixture();
  office.setAccess(m.id, "read-only");
  transport.hold = true;
  const work = office.send(m.id, "검토");
  await new Promise((r) => setImmediate(r));
  assert.throws(() => office.setAccess(m.id, "full"), /마치거나 중지/);
  transport.emit("request", {
    id: 44,
    method: "item/fileChange/requestApproval",
    params: { threadId: m.threadId },
  });
  assert.deepEqual(transport.responses.at(-1), {
    id: 44,
    result: { decision: "decline" },
  });
  assert.equal(office.approvals.length, 0);
  transport.complete(m.threadId!, "turn-1", "확인");
  await work;
});
test("full-access replacements inherit the seat's access, while internal handoff and onboarding stay read-only", async () => {
  const { office, transport, m } = await fixture();
  office.setAccess(m.id, "full");
  await office.send(m.id, "작업");
  await office.takeVacation(m.id);
  assert.equal(office.state.members[0].access, "full");
  const turns = transport.requests.filter((r) => r.method === "turn/start");
  assert.equal(turns[0].params.sandboxPolicy.type, "dangerFullAccess");
  for (const turn of turns.slice(1)) {
    assert.equal(turn.params.sandboxPolicy.type, "readOnly");
    assert.equal(turn.params.approvalPolicy, "never");
  }
  const file = path.join(office.dataDir, "office.json");
  const old = JSON.parse(readFileSync(file, "utf8"));
  delete old.members[0].access;
  delete old.archives[0].access;
  writeFileSync(file, JSON.stringify(old));
  const migrated = new Office(office.dataDir, new FakeCodex());
  assert.equal(migrated.state.members[0].access, "project");
  assert.equal(migrated.state.archives[0].access, "project");
});
test("threadless usage notifications reach the office even when no teammate is working", async () => {
  const { office, transport } = await fixture();
  transport.emit("notification", {
    method: "account/rateLimits/updated",
    params: {
      rateLimits: {
        limitId: "codex",
        primary: {
          usedPercent: 34,
          windowDurationMins: 10080,
          resetsAt: Math.floor(Date.now() / 1000) + 1000,
        },
      },
    },
  });
  assert.equal(
    office.snapshot().usage.buckets[0].primary?.remainingPercent,
    66,
  );
});
test("each department owns a player office and isolated notes that survive restart", async () => {
  const { office, d, project } = await fixture();
  const other = office.createDepartment("다른 부서", project);
  assert.equal(d.owner.name, "나");
  assert.ok(d.owner.appearance);
  assert.ok(d.owner.location);
  assert.deepEqual(other.note, { text: "", updatedAt: null });
  assert.equal(
    office.state.members.length,
    1,
    "the player is not a model worker",
  );
  office.setDepartmentNote(d.id, "첫 부서의 전략\n줄바꿈 유지");
  office.setDepartmentNote(other.id, "다른 부서의 메모");
  const restored = new Office(office.dataDir, new FakeCodex());
  assert.equal(
    restored.department(d.id).note.text,
    "첫 부서의 전략\n줄바꿈 유지",
  );
  assert.equal(restored.department(other.id).note.text, "다른 부서의 메모");
  assert.ok(restored.department(d.id).note.updatedAt);
  assert.throws(() => office.setDepartmentNote("unknown", "잘못된 저장"));
  assert.throws(() => office.setDepartmentNote(d.id, "x".repeat(60001)));
});
test("manager and receptionist-accountant have distinct reserved seats in every branch", async () => {
  const { office, d, m, transport, project } = await fixture();
  for (let i = 1; i < 11; i++) office.hire(d.id, `개발 ${i}`, "개발자", "one");
  const manager = office.hire(
    d.id,
    "팀장",
    "리드",
    "one",
    "project",
    "manager",
  );
  const accountant = office.hire(
    d.id,
    "경리",
    "리셉션",
    "one",
    "read-only",
    "accountant",
  );
  assert.equal(manager.seat, 8);
  assert.equal(accountant.seat, 9);
  assert.equal(m.seat, 0);
  assert.throws(
    () => office.hire(d.id, "추가 팀장", "리드", "one", "project", "manager"),
    /이미 팀장/,
  );
  assert.throws(
    () =>
      office.hire(d.id, "추가 경리", "경리", "one", "project", "accountant"),
    /이미 경리/,
  );
  assert.throws(
    () => office.hire(d.id, "열두째 개발자", "개발", "one"),
    /11석/,
  );
  assert.throws(() =>
    office.hire(d.id, "대표 시도", "대표", "one", "full", "owner" as any),
  );
  const other = office.createDepartment("두 번째 부서", project);
  assert.equal(
    office.hire(other.id, "다른 팀장", "팀장", "one", "project", "manager")
      .seat,
    8,
  );
  await office.send(manager.id, "계획을 세워 주세요");
  const oldThread = manager.threadId;
  await office.takeVacation(manager.id);
  const next = office.state.members.find(
    (m) => m.departmentId === d.id && m.position === "manager",
  )!;
  assert.equal(next.seat, 8);
  assert.notEqual(next.threadId, oldThread);
  assert.equal(next.generation, 2);
  assert.equal(
    office.state.members.filter((m) => m.departmentId === d.id).length,
    13,
  );
  assert.ok(
    transport.requests.some(
      (r) =>
        r.method === "thread/start" &&
        r.params.developerInstructions.includes("리드"),
    ),
  );
});
test("older offices migrate to suited developer seats without resetting existing sessions or notes", async () => {
  const { office, d, m } = await fixture();
  await office.send(m.id, "기존 대화");
  const file = path.join(office.dataDir, "office.json"),
    state = JSON.parse(readFileSync(file, "utf8"));
  delete state.departments[0].owner;
  delete state.departments[0].note;
  delete state.members[0].position;
  writeFileSync(file, JSON.stringify(state));
  const restored = new Office(office.dataDir, new FakeCodex());
  assert.equal(restored.member(m.id).position, "developer");
  assert.equal(restored.member(m.id).threadId, m.threadId);
  assert.equal(restored.member(m.id).messages.length, m.messages.length);
  assert.equal(restored.department(d.id).owner.name, "나");
  assert.ok(restored.department(d.id).owner.appearance);
});
test("20 user instructions automatically produce a persisted handoff, excluding internal turns", async () => {
  const { office, m } = await fixture();
  for (let i = 0; i < 19; i++) await office.send(m.id, `작업 ${i + 1}`);
  assert.equal(m.handoff, undefined);
  await office.send(m.id, "스무 번째 작업");
  assert.equal(m.instructionCount, 20);
  assert.equal(m.status, "idle");
  assert.equal(m.handoff?.instructionCount, 20);
  assert.equal(m.handoff?.source, "codex");
  assert.match(readFileSync(m.handoff!.path, "utf8"), /인수인계/);
});
test("vacation preserves seat and archive, starts a fresh thread, reads handoff, then waits", async () => {
  const { office, transport, m } = await fixture();
  await office.send(m.id, "README를 검토해");
  const oldThread = m.threadId;
  await office.takeVacation(m.id);
  const next = office.state.members[0];
  assert.notEqual(next.id, m.id);
  assert.notEqual(next.threadId, oldThread);
  assert.equal(next.seat, m.seat);
  assert.equal(next.generation, 2);
  assert.equal(next.instructionCount, 0);
  assert.equal(next.status, "idle");
  assert.equal(next.hasOnboarded, true);
  assert.equal(office.state.archives[0].id, m.id);
  assert.ok(office.state.archives[0].messages.length);
  const last = transport.requests
    .filter((r) => r.method === "turn/start")
    .at(-1)!;
  assert.match(last.params.input[0].text, /^당신은 휴가에서 복귀한 팀원입니다/);
  assert.match(last.params.input[0].text, /<previous_handoff>/);
  assert.equal(last.params.sandboxPolicy.type, "readOnly");
  const count = transport.requests.length;
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(
    transport.requests.length,
    count,
    "the returning member must wait for instructions",
  );
});
test("handoff failure retains the full transcript for the returning member", async () => {
  const { office, transport, m } = await fixture();
  await office.send(m.id, "중요한 미완료 요구사항");
  transport.failHandoff = true;
  await office.takeVacation(m.id);
  const next = office.state.members[0];
  assert.equal(next.previousHandoff?.source, "transcript");
  assert.match(next.previousHandoff!.text, /중요한 미완료 요구사항/);
  assert.equal(next.status, "idle");
});
test("interrupting instruction 20 saves a transcript handoff without restarting model work", async () => {
  const { office, transport, m } = await fixture();
  for (let i = 0; i < 19; i++) await office.send(m.id, `작업 ${i + 1}`);
  transport.hold = true;
  const task = office.send(m.id, "스무 번째 업무 중지");
  await new Promise((r) => setImmediate(r));
  await office.interrupt(m.id);
  await assert.rejects(task, /중지/);
  assert.equal(m.instructionCount, 20);
  assert.equal(m.handoff?.source, "transcript");
  assert.match(m.handoff!.text, /스무 번째 업무 중지/);
  assert.equal(
    transport.requests.filter((r) => r.method === "turn/start").length,
    20,
  );
});
test("model changes take effect next turn; active turns cannot overlap; approvals preserve RPC IDs", async () => {
  const { office, transport, m } = await fixture();
  transport.hold = true;
  const run = office.send(m.id, "오래 걸리는 작업");
  await new Promise((r) => setImmediate(r));
  await assert.rejects(office.send(m.id, "중복 작업"), /이미 업무/);
  office.setModel(m.id, "two");
  transport.emit("request", {
    id: "012",
    method: "item/commandExecution/requestApproval",
    params: { threadId: m.threadId, command: "npm test", reason: "test" },
  });
  assert.equal(m.status, "approval");
  office.approve("012", true);
  assert.equal(transport.responses[0].id, "012");
  assert.equal(m.status, "working");
  transport.complete(m.threadId!, "turn-1", "완료");
  await run;
  transport.hold = false;
  await office.send(m.id, "다음 작업");
  assert.equal(
    transport.requests.filter((r) => r.method === "turn/start").at(-1)!.params
      .model,
    "two",
  );
});
test("interrupt and restart retain conversation, resume the existing session, and recover corrupt data", async () => {
  const { office, transport, m, dir } = await fixture();
  transport.hold = true;
  const run = office.send(m.id, "진행 업무");
  await new Promise((r) => setImmediate(r));
  await office.interrupt(m.id);
  await assert.rejects(run, /중지/);
  assert.equal(m.status, "error");
  const recoveredTransport = new FakeCodex();
  const recovered = new Office(office.dataDir, recoveredTransport);
  await recovered.connectInfo("/fake/codex");
  await recovered.send(m.id, "재개해");
  assert.equal(recovered.state.members[0].threadId, m.threadId);
  assert.ok(
    recoveredTransport.requests.some((r) => r.method === "thread/resume"),
  );
  writeFileSync(path.join(dir, "bad.json"), "bad");
  const badDir = path.join(dir, "bad");
  mkdirSync(badDir);
  writeFileSync(path.join(badDir, "office.json"), "broken");
  const bad = new Office(badDir, new FakeCodex());
  assert.equal(bad.state.members.length, 0);
  assert.match(bad.state.activities[0].text, /복구 사본/);
  const backup = bad.state.activities[0].text.split(": ").at(-1)!;
  assert.ok(existsSync(backup));
  assert.equal(readFileSync(backup, "utf8"), "broken");
});

test("character styles and player location persist per department without changing model sessions", async () => {
  const { office, d, m, project } = await fixture();
  const other = office.createDepartment("별도 부서", project);
  const hire = office.hire(
    d.id,
    "서연",
    "개발자",
    "one",
    "project",
    "developer",
    { gender: "female", style: 2 },
  );
  assert.deepEqual(hire.appearance, { gender: "female", style: 2 });
  assert.throws(() =>
    office.hire(d.id, "잘못된 외형", "개발자", "one", "project", "developer", {
      gender: "male",
      style: 999,
    }),
  );
  office.setOwnerAppearance(d.id, { gender: "female", style: 3 });
  office.setOwnerLocation(d.id, { x: 600, y: 420 });
  assert.deepEqual(other.owner.appearance, d.owner.appearance);
  assert.notDeepEqual(other.owner.location, d.owner.location);
  assert.throws(() => office.setOwnerLocation(d.id, { x: 800, y: 190 }));
  assert.throws(() => office.setOwnerLocation(d.id, { x: NaN, y: 200 }));
  assert.throws(() =>
    office.setOwnerAppearance(d.id, { gender: "male", style: 999 }),
  );
  const restored = new Office(office.dataDir, new FakeCodex());
  assert.deepEqual(restored.department(d.id).owner, d.owner);
  assert.deepEqual(restored.member(hire.id).appearance, hire.appearance);
  assert.equal(restored.member(m.id).threadId, m.threadId);
  const appearance = hire.appearance;
  await office.takeVacation(hire.id);
  const next = office.state.members.find((v) => v.seat === hire.seat)!;
  assert.equal(next.appearance?.gender, "female");
  assert.deepEqual(next.appearance, appearance);
  assert.equal(next.color, hire.color);
  assert.equal(next.name, hire.name);
  assert.deepEqual(
    office.state.archives.find((v) => v.id === hire.id)?.appearance,
    appearance,
  );
});

test("vacation waits for the unencumbered exit before the team member returns and reads the handoff", async () => {
  const { office, m, transport } = await fixture();
  m.name = "Dwight Schrute";
  m.appearance = { gender: "male", style: 2 };
  const waits: { duration: number; resolve: () => void }[] = [];
  (office as any).animationWait = (duration: number) =>
    new Promise<void>((resolve) => waits.push({ duration, resolve }));
  const vacation = office.takeVacation(m.id);
  const until = async (check: () => boolean) => {
    for (let i = 0; i < 100 && !check(); i++)
      await new Promise((r) => setTimeout(r, 5));
    assert.ok(check());
  };
  await until(() => m.status === "vacation" && waits.length === 1);
  assert.equal(m.journey?.kind, "vacation-departure");
  assert.equal(m.journey?.walkStartsAt, m.journey?.startedAt);
  assert.ok(office.state.members.some((x) => x.id === m.id));
  assert.equal(office.state.archives.length, 0);
  waits[0].resolve();
  await until(() => waits.length === 2);
  const next = office.state.members.find((x) => x.seat === m.seat)!;
  assert.notEqual(next.id, m.id);
  assert.equal(next.name, "Dwight Schrute");
  assert.deepEqual(next.appearance, m.appearance);
  assert.equal(next.journey?.kind, "arrival");
  assert.equal(next.threadId, undefined);
  assert.equal(office.state.archives[0].id, m.id);
  assert.equal(office.state.archives[0].journey, undefined);
  await assert.rejects(
    () => office.send(next.id, "입장 중 중복 실행"),
    /이미 업무/,
  );
  waits[1].resolve();
  await vacation;
  assert.equal(next.status, "idle");
  assert.equal(next.journey, undefined);
  assert.ok(next.hasOnboarded);
  assert.ok(next.threadId);
  assert.ok(
    transport.requests.some(
      (r) => r.method === "turn/start" && r.params.threadId === next.threadId,
    ),
  );
});

test("dismissal preserves handoff and archives without hiring a successor", async () => {
  const { office, m, d } = await fixture();
  await office.send(m.id, "작업 확인");
  const thread = m.threadId;
  await office.dismiss(m.id);
  assert.equal(
    office.state.members.filter((x) => x.departmentId === d.id).length,
    0,
  );
  const old = office.state.archives.find((x) => x.id === m.id)!;
  assert.ok(old.handoff);
  assert.equal(old.threadId, thread);
  assert.equal(old.dismissed, true);
  assert.ok(existsSync(old.handoff!.path));
  const next = office.hire(d.id, "새 채용", "개발", "one");
  assert.equal(next.seat, m.seat);
});
test("owner identity is global and Erin shares one thread, project, and consistent identity in every branch", async () => {
  const { office, d, project, transport } = await fixture();
  const other = office.createDepartment("다른 방", project);
  office.setOwnerAppearance(other.id, { gender: "female", style: 3 });
  assert.deepEqual(d.owner.appearance, other.owner.appearance);
  const erin = office.linkErin("linked-thread-existing", project, [
    { id: "history", role: "user", text: "Office 앱을 개발해줘", at: 1 },
  ]);
  const oldId = erin.id,
    oldThread = erin.threadId;
  office.enterDepartment(d.id);
  office.enterDepartment(other.id);
  await office.send(erin.id, "Office 앱 수정");
  assert.equal(erin.threadId, oldThread);
  assert.equal(erin.id, oldId);
  assert.ok(
    transport.requests.some(
      (r) => r.method === "thread/resume" && r.params.threadId === oldThread,
    ),
  );
  assert.equal(
    transport.requests.find(
      (r) => r.method === "turn/start" && r.params.threadId === oldThread,
    )?.params.cwd,
    office.state.officeProject,
  );
  await office.takeVacation(erin.id);
  const replacement = office.state.members.find((x) => x.companion)!;
  assert.notEqual(replacement.id, oldId);
  assert.notEqual(replacement.threadId, oldThread);
  assert.equal(replacement.name, "Erin Hannon");
  assert.deepEqual(replacement.appearance, { gender: "female", style: 1 });
  assert.ok(replacement.previousHandoff);
  assert.ok(replacement.hasOnboarded);
  const restored = new Office(office.dataDir, new FakeCodex());
  assert.deepEqual(
    restored.state.departments[0].owner.appearance,
    restored.state.departments[1].owner.appearance,
  );
  assert.equal(restored.state.erinId, replacement.id);
});

test("productive notifications restore progress while reasoning and usage heartbeats do not; completion clears progress", async () => {
  const { office, m, transport } = await fixture();
  transport.hold = true;
  const send = office.send(m.id, "오래 걸리는 작업");
  for (let i = 0; i < 100 && !m.threadId; i++)
    await new Promise((r) => setTimeout(r, 2));
  assert.ok(m.progress);
  m.progress!.lastProgressAt = 1;
  transport.emit("notification", {
    method: "account/rateLimits/updated",
    params: { rateLimits: {} },
  });
  transport.emit("notification", {
    method: "item/reasoning/textDelta",
    params: { threadId: m.threadId, turnId: "turn-1", delta: "still thinking" },
  });
  assert.equal(m.progress!.lastProgressAt, 1);
  transport.emit("notification", {
    method: "item/agentMessage/delta",
    params: {
      threadId: m.threadId,
      turnId: "wrong-turn",
      itemId: "wrong",
      delta: "stale",
    },
  });
  assert.equal(m.progress!.lastProgressAt, 1);
  transport.emit("notification", {
    method: "item/commandExecution/outputDelta",
    params: {
      threadId: m.threadId,
      turnId: "turn-1",
      itemId: "out",
      delta: "test completed",
    },
  });
  assert.ok(m.progress!.lastProgressAt > 1);
  assert.equal(m.status, "working");
  transport.complete(m.threadId!, "turn-1", "완료");
  await send;
  assert.equal(m.status, "idle");
  assert.equal(m.progress, undefined);
});

test("per-member reasoning is validated, sent on every turn, saved and inherited by replacements", async () => {
  const { office, transport, d, m } = await fixture();
  assert.equal(m.reasoningEffort, "medium");
  const other = office.hire(d.id, "다른 팀원", "개발", "two", "project", "developer", undefined, undefined, "high");
  assert.equal(other.reasoningEffort, "high");
  assert.throws(() => office.setReasoningEffort(m.id, "ultra"), /지원하는 추론/);
  assert.throws(() => office.hire(d.id, "오류", "개발", "two", "project", "developer", undefined, undefined, "medium"), /지원하는 추론/);
  transport.hold = true;
  const work = office.send(m.id, "작업");
  await new Promise(r => setImmediate(r));
  const first = transport.requests.filter(r => r.method === "turn/start").at(-1)!;
  assert.equal(first.params.effort, "medium");
  office.setReasoningEffort(m.id, "high");
  assert.equal(first.params.effort, "medium", "active turn retains its original effort");
  transport.complete(m.threadId!, "turn-1", "완료");
  await work;
  transport.hold = false;
  await office.send(m.id, "다음 업무");
  assert.equal(transport.requests.filter(r => r.method === "turn/start").at(-1)!.params.effort, "high");
  office.setReasoningEffort(m.id, "medium");
  office.setModel(m.id, "two");
  assert.equal(m.reasoningEffort, "low", "unsupported level resets to new model default");
  office.setReasoningEffort(m.id, "high");
  office.setModel(m.id, "one");
  assert.equal(m.reasoningEffort, "high", "supported level survives model change");
  assert.equal(other.reasoningEffort, "high");
  const recovered = new Office(office.dataDir, new FakeCodex(), async () => {});
  await recovered.connectInfo("/fake/codex");
  assert.equal(recovered.member(m.id).reasoningEffort, "high");
  await office.takeVacation(m.id);
  const next = office.state.members.find(x => x.seat === m.seat)!;
  assert.equal(next.reasoningEffort, "high");
  assert.equal(office.state.archives.at(-1)!.reasoningEffort, "high");
  assert.ok(transport.requests.filter(r => r.method === "turn/start").slice(1).every(r => r.params.effort === "high"), "handoff and onboarding use the same effort");
});

test("legacy members adopt catalog defaults; missing reasoning metadata never creates unsupported options", async () => {
  const { office, m } = await fixture();
  delete m.reasoningEffort;
  writeFileSync(path.join(office.dataDir, "office.json"), JSON.stringify(office.state));
  const transport = new FakeCodex();
  const recovered = new Office(office.dataDir, transport, async () => {});
  await recovered.connectInfo("/fake/codex");
  assert.equal(recovered.member(m.id).reasoningEffort, "medium");
  recovered.connection.models[0].supportedReasoningEfforts = undefined;
  recovered.setModel(m.id, "one");
  assert.equal(recovered.member(m.id).reasoningEffort, undefined);
  assert.throws(() => recovered.setReasoningEffort(m.id, "high"), /지원하는 추론/);
  await recovered.send(m.id, "검토");
  assert.equal("effort" in transport.requests.filter(r => r.method === "turn/start").at(-1)!.params, false);
});

test("commentary, final answers and reasoning stay distinct; only terminal turn status ends work", async () => {
  const { office, transport, m } = await fixture();
  transport.hold = true;
  const work = office.send(m.id, "안녕");
  await new Promise(r => setImmediate(r));
  const event = (method: string, extra: any) => transport.emit("notification", {method, params:{threadId:m.threadId,turnId:"turn-1",...extra}});
  event("item/started",{item:{type:"reasoning",id:"hidden",summary:["private"]}});
  event("item/reasoning/textDelta",{itemId:"hidden",delta:"private deliberation"});
  event("item/completed",{item:{type:"agentMessage",id:"progress",text:"확인하고 있습니다.",phase:"commentary"}});
  event("item/completed",{item:{type:"agentMessage",id:"answer",text:"안녕하세요.",phase:"final_answer"}});
  assert.equal(m.status,"working", "a completed message is not a completed turn");
  assert.equal(office.isBusy(),true);
  assert.equal(m.messages.find(x=>x.id==="progress")!.phase,"commentary");
  assert.equal(m.messages.find(x=>x.id==="answer")!.phase,"final_answer");
  assert.equal(m.messages.some(x=>x.text.includes("private")),false);
  event("turn/completed",{turn:{id:"wrong-turn",status:"completed"}});
  assert.equal(m.status,"working");
  event("turn/completed",{turn:{id:"turn-1",status:"completed",items:[{type:"agentMessage",id:"answer",text:"안녕하세요!",phase:"final_answer"}]}});
  await work;
  assert.equal(m.status,"idle");assert.equal(office.isBusy(),false);assert.equal(m.progress,undefined);
  assert.equal(m.messages.filter(x=>x.id==="answer").length,1);
  assert.equal(m.messages.find(x=>x.id==="answer")!.text,"안녕하세요!");
  transport.hold = false;
  await office.send(m.id,"다음 질문");
  assert.equal(m.instructionCount,2);
});

test("a fast terminal response without streamed item events is captured and unlocks the existing thread", async () => {
  const { office, transport, m } = await fixture();
  m.threadId="existing-session";
  const request=transport.request.bind(transport);
  transport.request=async (method,params)=>{
    if(method!=="turn/start")return request(method,params);
    transport.requests.push({method,params});
    transport.emit("notification",{method:"turn/completed",params:{threadId:params.threadId,turn:{id:"fast",status:"completed",items:[{type:"agentMessage",id:"answer",text:"2",phase:"final_answer"}]}}});
    return {turn:{id:"fast"}};
  };
  await office.send(m.id,"1+1은?");
  assert.equal(m.status,"idle");assert.equal(office.isBusy(),false);
  assert.equal(m.messages.at(-1)!.text,"2");assert.equal(m.messages.at(-1)!.phase,"final_answer");
  const resume=transport.requests.find(r=>r.method==="thread/resume")!;
  assert.equal(resume.params.threadId,"existing-session");
  assert.match(resume.params.developerInstructions,/latest user message directly/);
  assert.match(resume.params.developerInstructions,/final answer and wait/);
});

test("handoffs automatically update one project docs/office Markdown every 20 instructions and can be refreshed", async () => {
  const {office,transport,m,project}=await fixture();
  for(let i=0;i<20;i++)await office.send(m.id,`업무 ${i+1}`);
  const file=m.handoff!.path;
  assert.equal(file,path.join(realpathSync(project),'docs','office',`handoff-${m.id}.md`));
  assert.equal(m.handoff!.managed,true);
  transport.handoffText='# 최신 인수인계\n두 번째 주기 완료';
  for(let i=20;i<40;i++)await office.send(m.id,`업무 ${i+1}`);
  assert.equal(m.handoff!.path,file);assert.equal(m.handoff!.instructionCount,40);
  assert.match(readFileSync(file,'utf8'),/두 번째 주기/);
  transport.handoffText='# 수동 업데이트';await office.updateHandoff(m.id);
  assert.equal(m.handoff!.path,file);assert.equal(readFileSync(file,'utf8'),'# 수동 업데이트');
  assert.equal(m.status,'idle');assert.equal(office.isBusy(),false);
});

test("Erin can be dismissed globally without a replacement and saves her handoff in the Office project", async () => {
  const {office,d,project,dir}=await fixture();
  const officeProject=path.join(dir,'Office');mkdirSync(officeProject);
  const other=office.createDepartment('두 번째 부서',project);
  const erin=office.linkErin('existing-erin-thread',officeProject,[]);
  await office.dismiss(erin.id);
  assert.equal(office.state.members.some(m=>m.companion),false);
  assert.equal(office.state.erinId,undefined);
  const old=office.state.archives.find(m=>m.id===erin.id)!;
  assert.equal(old.dismissed,true);assert.equal(old.threadId,'existing-erin-thread');
  assert.equal(old.handoff!.path,path.join(realpathSync(officeProject),'docs','office',`handoff-${erin.id}.md`));
  assert.match(readFileSync(old.handoff!.path,'utf8'),new RegExp(officeProject));
  assert.equal(existsSync(path.join(realpathSync(project),'docs','office',`handoff-${erin.id}.md`)),false);
  office.enterDepartment(d.id);office.enterDepartment(other.id);
  const restored=new Office(office.dataDir,new FakeCodex());
  assert.equal(restored.state.erinId,undefined);assert.equal(restored.state.members.some(m=>m.companion),false);
});

test("deleting a handoff clears predecessor/successor references, rejects active use, and survives restart", async () => {
  const {office,transport,m}=await fixture();
  await office.send(m.id,'작업');await office.takeVacation(m.id);
  const next=office.state.members.find(x=>x.seat===m.seat)!,old=office.state.archives.find(x=>x.id===m.id)!,file=old.handoff!.path;
  assert.equal(next.previousHandoff!.path,file);
  transport.hold=true;const work=office.send(next.id,'파일 확인');await new Promise(r=>setImmediate(r));
  await assert.rejects(()=>office.deleteHandoff(old.id),/업무가 끝난 뒤/);
  transport.complete(next.threadId!,`turn-${transport.nextTurn}`,'완료');await work;
  await assert.rejects(()=>office.deleteHandoff(old.id,async()=>{throw Error('trash failed')}),/trash failed/);
  assert.equal(existsSync(file),true);assert.ok(old.handoff);assert.ok(next.previousHandoff);
  const messages=structuredClone(old.messages);await office.deleteHandoff(old.id);
  assert.equal(existsSync(file),false);assert.equal(old.handoff,undefined);assert.equal(next.previousHandoff,undefined);
  assert.deepEqual(old.messages,messages);
  const restored=new Office(office.dataDir,new FakeCodex());
  assert.equal(restored.state.archives.find(x=>x.id===old.id)!.handoff,undefined);
  assert.equal(existsSync(file),false,'deleted files are not resurrected by migration');
});

test("imported handoffs are managed copies; deleting them preserves the external original", async () => {
  const {office,d,dir,project}=await fixture();
  const original=path.join(dir,'external.md');writeFileSync(original,'# 외부 인수인계');
  const hire=office.hire(d.id,'신입','개발','one','project','developer',undefined,original);
  for(let i=0;i<20&&hire.status!=='idle';i++)await new Promise(r=>setImmediate(r));
  const copy=hire.previousHandoff!;
  assert.equal(copy.path,path.join(realpathSync(project),'docs','office',`import-${hire.id}.md`));assert.equal(copy.source,'document');
  assert.equal(readFileSync(copy.path,'utf8'),'# 외부 인수인계');
  await office.deleteHandoff(hire.id);assert.equal(existsSync(copy.path),false);assert.equal(readFileSync(original,'utf8'),'# 외부 인수인계');
});

test("legacy handoffs migrate to their writer's project while shared links and original backups remain", async () => {
  const {office,m,project}=await fixture();
  await office.send(m.id,'작업');await office.takeVacation(m.id);
  const next=office.state.members.find(x=>x.seat===m.seat)!,old=office.state.archives.find(x=>x.id===m.id)!;
  unlinkSync(old.handoff!.path);
  const legacyDir=path.join(office.dataDir,'handoffs');mkdirSync(legacyDir);const legacy=path.join(legacyDir,`${old.id}-1.md`);
  const h={text:'# 이전 자료',path:legacy,at:1,instructionCount:1,source:'codex' as const};writeFileSync(legacy,h.text);old.handoff=h;next.previousHandoff={...h};
  writeFileSync(path.join(office.dataDir,'office.json'),JSON.stringify(office.state));
  const recovered=new Office(office.dataDir,new FakeCodex());
  const moved=recovered.state.archives.find(x=>x.id===old.id)!.handoff!;
  assert.equal(moved.path,path.join(realpathSync(project),'docs','office',`handoff-${old.id}.md`));
  assert.equal(recovered.member(next.id).previousHandoff!.path,moved.path);assert.equal(existsSync(legacy),true);
  // Existing project files are not overwritten by startup migration.
  writeFileSync(moved.path,'# 프로젝트에서 편집한 자료');new Office(office.dataDir,new FakeCodex());
  assert.equal(readFileSync(moved.path,'utf8'),'# 프로젝트에서 편집한 자료');
});


test("receptionists hired in any department always use Office for threads, turns, permissions, handoffs and successors", async () => {
  for(const useOther of [false,true]){
  const {office,transport,d,dir,project}=await fixture();
  const officeProject=path.join(dir,'Office');mkdirSync(officeProject);office.state.officeProject=realpathSync(officeProject);
  const other=office.createDepartment('다른 부서',project);
  const department=useOther?other:d;
    const accountant=office.hire(department.id,'경리','경리','one','project','accountant');
    assert.throws(() => office.hire((useOther?d:other).id,'중복 경리','경리','one','project','accountant'), /이미 경리/);
    office.setDepartmentNote(d.id, '부서 메모');
    office.setErinNote('공용 메모');
    assert.equal(office.state.erinNote?.text, '공용 메모');
    assert.equal(d.note.text, '부서 메모');
    assert.equal(other.note.text, '');
    accountant.threadId='existing-accountant-'+department.id;
    await office.send(accountant.id,'업무');
    const resume=transport.requests.filter(r=>r.method==='thread/resume'&&r.params.threadId===accountant.threadId).at(-1)!;
    assert.equal(resume.params.cwd,realpathSync(officeProject));
    const turn=transport.requests.filter(r=>r.method==='turn/start'&&r.params.threadId===accountant.threadId).at(-1)!;
    assert.equal(turn.params.cwd,realpathSync(officeProject));
    assert.deepEqual(turn.params.sandboxPolicy.writableRoots,[realpathSync(officeProject)]);
    await office.takeVacation(accountant.id);
    const next=office.state.members.find(m=>m.departmentId===department.id&&m.position==='accountant')!;
    assert.equal(path.dirname(next.previousHandoff!.path),path.join(realpathSync(officeProject),'docs','office'));
    assert.equal(transport.requests.filter(r=>r.method==='turn/start').at(-1)!.params.cwd,realpathSync(officeProject));
  }
});

test("hiring into a selected seat preserves it and rejects occupied or wrong-role seats", async () => {
  const { office, d } = await fixture();
  const hireAt = (seat: number) => office.hire(d.id, "자리 검증", "개발", "one", "project", "developer", {gender:"female",style:1}, undefined, undefined, seat);
  for (const seat of [12,4,1]) assert.equal(hireAt(seat).seat, seat);
  assert.throws(()=>hireAt(12), /이미 팀원이 있는 자리/);
  for (const seat of [-1,8,9,99,1.5]) assert.throws(()=>hireAt(seat), /사용할 수 없는 자리/);
  const automatic = office.hire(d.id,"자동 배치","개발","one");
  assert.equal(automatic.seat, 2);
  assert.equal(office.state.members.length, 5);
});

test("queued messages run only after successful completion and cancellation prevents execution", async () => {
  const { office, transport, m } = await fixture();
  delete m.journey; transport.hold = true;
  const wait = async (predicate:()=>boolean) => { for(let i=0;i<500;i++){if(predicate())return;await new Promise(r=>setTimeout(r,10));} throw Error('queue timeout'); };
  const first=office.send(m.id,'첫 작업');
  await wait(()=>transport.requests.some(r=>r.method==='turn/start'));
  office.queueMessage(m.id,'예약 작업');
  assert.equal(transport.requests.filter(r=>r.method==='turn/start').length,1);
  const turn=transport.requests.find(r=>r.method==='turn/start')!;
  transport.complete(turn.params.threadId,'turn-1','완료');
  await wait(()=>transport.requests.filter(r=>r.method==='turn/start').length===2);
  assert.equal(m.queuedMessages?.length || 0,0);
  assert.equal(m.workLogs?.length,2);
  assert.equal(m.messages.filter(x=>x.role==='user').at(-1)?.text,'예약 작업');
  office.queueMessage(m.id,'취소할 작업');office.queueMessage(m.id);
  transport.complete(turn.params.threadId,'turn-2','완료');await first;
  assert.equal(transport.requests.filter(r=>r.method==='turn/start').length,2);
});

test("failed work preserves its queued message without starting another task", async () => {
  const { office, transport, m } = await fixture();delete m.journey;transport.hold=true;
  const first=office.send(m.id,'첫 작업');const rejected=assert.rejects(first);
  for(let i=0;i<500&&!transport.requests.some(r=>r.method==='turn/start');i++)await new Promise(r=>setTimeout(r,10));
  office.queueMessage(m.id,'대기할 작업');
  transport.emit('notification',{method:'turn/completed',params:{threadId:m.threadId,turn:{id:'turn-1',status:'failed',error:{message:'실패'}}}});
  await rejected;assert.equal(m.queuedMessages?.[0].text,'대기할 작업');
  assert.equal(transport.requests.filter(r=>r.method==='turn/start').length,1);
});

const routineTimeAt = (day: string, time: string) => Date.parse(`${day}T${time}:00+09:00`);
const workTurns = (transport: FakeCodex) => transport.requests.filter(request => request.method === "turn/start");
const routineMessages = (member: import("./types").Member) => member.messages.filter(message => message.kind === "routine");

test("daily routines check Seoul time, catch up today, and keep the daily record on restart and edit", async () => {
  const { office, transport, d, m, project } = await fixture();
  const other = office.hire(d.id, "유진", "개발자", "one");
  delete m.journey;
  delete other.journey;
  const first = office.saveRoutine(m.id, { time: "09:30", text: "첫 루틴", enabled: true });
  const second = office.saveRoutine(m.id, { time: "16:00", text: "오후 루틴", enabled: true });
  office.saveRoutine(other.id, { time: "09:30", text: "다른 인원 루틴", enabled: true });
  office.saveRoutine(other.id, { time: "00:00", text: "일시 정지 루틴", enabled: false });
  assert.throws(() => office.saveRoutine(m.id, { time: "24:00", text: "잘못된 루틴", enabled: true }), /루틴 시각/);

  const start = "2026-12-08";
  let time = routineTimeAt(start, "09:29");
  const now = () => time;
  await office.runDueRoutines(now);
  assert.equal(workTurns(transport).length, 0);

  time = routineTimeAt(start, "09:30");
  const disk = path.join(office.dataDir, "office.json");
  const savedWork: string[] = [];
  const request = transport.request.bind(transport);
  transport.request = async (method, params) => {
    if (method === "turn/start") {
      const state = JSON.parse(readFileSync(disk, "utf8"));
      for (const member of state.members)
        if (member.threadId === params.threadId && member.routines?.some((routine: { lastRunDay?: string }) => routine.lastRunDay === start))
          savedWork.push(member.workLogs.at(-1).prompt);
    }
    return request(method, params);
  };
  await Promise.all([office.runDueRoutines(now), office.runDueRoutines(now)]);
  assert.equal(workTurns(transport).length, 2);
  assert.deepEqual(savedWork.sort(), ["다른 인원 루틴", "첫 루틴"]);
  assert.equal(routineMessages(m).length, 1);
  assert.equal(m.instructionCount, 1);
  assert.equal(m.workLogs?.[0].status, "completed");
  assert.equal(office.saveRoutine(m.id, { time: "08:00", text: "바꾼 루틴", enabled: true }, first.id).lastRunDay, start);

  const restartedTransport = new FakeCodex();
  const restarted = new Office(office.dataDir, restartedTransport, async () => {}, project);
  await restarted.connectInfo("/fake/codex");
  time = routineTimeAt(start, "23:58");
  await restarted.runDueRoutines(now);
  assert.equal(workTurns(restartedTransport).length, 1);
  assert.equal(restarted.member(m.id).routines?.find(item => item.id === second.id)?.lastRunDay, start);
  await restarted.runDueRoutines(now);
  assert.equal(workTurns(restartedTransport).length, 1);

  time = routineTimeAt("2026-12-11", "09:30");
  await restarted.runDueRoutines(now);
  assert.equal(workTurns(restartedTransport).length, 3);
  assert.equal(routineMessages(restarted.member(m.id)).at(-1)?.text, "바꾼 루틴");
  time = routineTimeAt("2026-12-09", "09:30");
  await restarted.runDueRoutines(now);
  assert.equal(workTurns(restartedTransport).length, 3);
});

test("due routines wait for the member and skip a missed date while preparing a thread", async () => {
  const { office, transport, m } = await fixture();
  delete m.journey;
  const routine = office.saveRoutine(m.id, { time: "23:59", text: "마감 루틴", enabled: true });
  let time = routineTimeAt("2026-12-08", "23:59");
  const now = () => time;
  m.status = "working";
  await office.runDueRoutines(now);
  assert.equal(workTurns(transport).length, 0);
  m.status = "idle";

  const request = transport.request.bind(transport);
  let release!: () => void;
  const ready = new Promise<void>(resolve => { release = resolve; });
  let signal!: () => void;
  const preparing = new Promise<void>(resolve => { signal = resolve; });
  transport.request = async (method, params) => {
    if (method === "thread/start") {
      signal();
      await ready;
    }
    return request(method, params);
  };
  const pending = office.runDueRoutines(now);
  await preparing;
  time = routineTimeAt("2026-12-09", "00:00");
  release();
  await pending;
  assert.equal(workTurns(transport).length, 0);
  assert.equal(routine.lastRunDay, undefined);
  assert.equal(routineMessages(m).length, 0);
  assert.equal(m.status, "idle");
  await office.runDueRoutines(now);
  assert.equal(workTurns(transport).length, 0);

  time = routineTimeAt("2026-12-09", "23:59");
  await office.runDueRoutines(now);
  assert.equal(workTurns(transport).length, 1);
  assert.equal(routine.lastRunDay, "2026-12-09");
});

test("a routine that started before failure or vacation stays recorded for the day", async () => {
  const { office, transport, m } = await fixture();
  delete m.journey;
  const now = () => routineTimeAt("2026-12-08", "09:00");
  const routine = office.saveRoutine(m.id, { time: "08:00", text: "실행 후 오류", enabled: true });
  const request = transport.request.bind(transport);
  transport.request = async (method, params) => {
    if (method === "turn/start" && params.input[0].text.startsWith(routine.text)) throw new Error("응답 연결이 끊겼습니다.");
    return request(method, params);
  };
  await office.runDueRoutines(now);
  assert.equal(routine.lastRunDay, "2026-12-08");
  assert.equal(m.workLogs?.[0].status, "failed");
  await office.runDueRoutines(now);
  assert.equal(routineMessages(m).length, 1);
  await office.takeVacation(m.id);
  const returning = office.state.members.find(member => member.name === m.name)!;
  assert.notEqual(returning.id, m.id);
  assert.equal(returning.routines?.[0].id, routine.id);
  assert.equal(returning.routines?.[0].lastRunDay, "2026-12-08");
  await office.runDueRoutines(now);
  assert.equal(routineMessages(returning).length, 0);
});

test('work journal records each command once and restores entries after restart', async () => {
  const {office, transport, m, dir, project} = await fixture();delete m.journey;
  await office.send(m.id,'README 정리');await office.send(m.id,'검증 결과 확인');
  assert.equal(m.workLogs?.length,2);
  assert.deepEqual(m.workLogs?.map(l=>l.status),['completed','completed']);
  assert.equal(m.workLogs?.[0].request,'README 정리');
  assert.deepEqual(m.workLogs?.[0].items,['확인했습니다.']);
  assert.equal(transport.requests.filter(r=>r.method==='turn/start').length,2);
  office.save();
  const restored=new Office(path.join(dir,'data'),new FakeCodex(),async()=>{},project);
  assert.deepEqual(restored.member(m.id).workLogs,m.workLogs);
  assert.equal(m.workResults?.length, 2);
  assert.ok(m.workResults?.every(result => result.kind === 'completed'));
  assert.deepEqual(restored.member(m.id).workResults, m.workResults);
  const firstId = m.workResults![0].id;
  office.acknowledgeWorkResults(m.id, [firstId]);
  assert.equal(m.workResults?.length, 1);
  office.acknowledgeWorkResults(m.id, [firstId]);
  assert.equal(m.workResults?.length, 1, 'a stale click cannot acknowledge a newer result');
  assert.deepEqual(new Office(path.join(dir,'data'),new FakeCodex(),async()=>{},project).member(m.id).workResults, m.workResults);
});

test('failed and interrupted commands produce concise journal entries', async () => {
  const {office,transport,m}=await fixture();delete m.journey;transport.hold=true;
  const task=office.send(m.id,'중단 검증');const rejected=assert.rejects(task);
  for(let i=0;i<500&&!transport.requests.some(r=>r.method==='turn/start');i++)await new Promise(r=>setTimeout(r,10));
  transport.emit('notification',{method:'turn/completed',params:{threadId:m.threadId,turn:{id:'turn-1',status:'interrupted'}}});
  await rejected;assert.equal(m.workLogs?.length,1);assert.equal(m.workLogs?.[0].status,'interrupted');
  assert.equal(m.workResults?.[0].kind, 'attention');
  assert.ok(m.workLogs?.[0].finishedAt);assert.match(m.workLogs![0].items[0],/중지/);
});

test('queued instructions preserve FIFO order, repeated text and individual cancellation', async()=>{
  const {office,transport,m}=await fixture();delete m.journey;transport.hold=true;
  const wait=async(count:number)=>{for(let i=0;i<500;i++){if(transport.requests.filter(r=>r.method==='turn/start').length===count)return;await new Promise(r=>setTimeout(r,10));}throw Error('queue timeout');};
  const task=office.send(m.id,'첫 작업');await wait(1);
  office.queueMessage(m.id,'같은 지시');office.queueMessage(m.id,'취소할 중간 지시');office.queueMessage(m.id,'같은 지시');
  const ids=m.queuedMessages!.map(q=>q.id);assert.equal(new Set(ids).size,3);
  office.queueMessage(m.id,undefined,ids[1]);
  transport.complete(m.threadId!,'turn-1','완료');await wait(2);
  assert.deepEqual(m.queuedMessages?.map(q=>q.id),[ids[2]]);
  transport.complete(m.threadId!,'turn-2','완료');await wait(3);
  transport.complete(m.threadId!,'turn-3','완료');await task;
  assert.deepEqual(m.messages.filter(x=>x.role==='user').map(x=>x.text),['첫 작업','같은 지시','같은 지시']);
  assert.equal(m.workLogs?.length,3);
});

test('legacy single reservations migrate without starting a task after reload', async()=>{
  const {office,dir,project,m}=await fixture();m.queuedMessage='기존 예약';office.save();
  const transport=new FakeCodex();const restored=new Office(path.join(dir,'data'),transport,async()=>{},project);
  assert.equal(restored.member(m.id).queuedMessages?.[0].text,'기존 예약');assert.equal(restored.member(m.id).queuedMessage,undefined);
  assert.equal(transport.requests.length,0);
});

test('reservation edits preserve identity and order and reject stale edits', async()=>{
  const {office,m}=await fixture();delete m.journey;
  m.queuedMessages=[{id:'a',text:'원래 지시'},{id:'b',text:'다음 지시'}];
  office.queueMessage(m.id,'수정 지시','a');
  assert.deepEqual(m.queuedMessages,[{id:'a',text:'수정 지시'},{id:'b',text:'다음 지시'}]);
  assert.throws(()=>office.queueMessage(m.id,'지난 지시','missing'),/이미 실행/);
});

test('journal read state persists and reading running entries leaves the final result unread', async()=>{
  const {office,m,dir,project}=await fixture();delete m.journey;
  await office.send(m.id,'기록');
  const log=m.workLogs![0];assert.equal(log.readAt,undefined);
  office.readWorkLog(m.id,log.id);assert.ok(log.readAt!>=log.finishedAt!);
  office.save();
  const restored=new Office(path.join(dir,'data'),new FakeCodex(),async()=>{},project);
  assert.equal(restored.member(m.id).workLogs![0].readAt,log.readAt);
  log.status='running';delete log.readAt;office.readWorkLog(m.id,log.id);assert.equal(log.readAt,undefined);
});

test('bulk journal confirmation only marks selected finished logs for the specified active or archived member', async()=>{
  const {office,m,dir,project}=await fixture();delete m.journey;
  const log = (id:string,status: WorkLog['status'] = 'completed'): WorkLog => ({id,request:id,status,startedAt:1,finishedAt:status==='running'?undefined:2,items:[]});
  m.workLogs = [log('first'),log('second','interrupted'),log('running','running'),log('new')];
  const archived = {...m,id:'archived',archivedAt:Date.now(),workLogs:[log('first')]};
  office.state.archives.push(archived);
  office.readWorkLogs(m.id,['first','second','running']);
  const confirmedAt=m.workLogs[0].readAt;
  assert.ok(confirmedAt);
  assert.deepEqual(m.workLogs.map(log=>!!log.readAt),[true,true,false,false]);
  assert.equal(archived.workLogs[0].readAt,undefined);
  office.readWorkLogs(m.id,['first']);
  assert.equal(m.workLogs[0].readAt,confirmedAt);
  office.readWorkLogs(archived.id,['first']);
  office.save();
  const restored=new Office(path.join(dir,'data'),new FakeCodex(),async()=>{},project);
  assert.deepEqual(restored.member(m.id).workLogs?.map(log=>!!log.readAt),[true,true,false,false]);
  assert.ok(restored.state.archives.find(member=>member.id===archived.id)?.workLogs?.[0].readAt);
});

test('Erin records greetings and each follow-up in her shared journal without extra model calls', async()=>{
  const {office,transport,project,dir}=await fixture();
  const erin=office.linkErin('journal-erin-thread',project,[]);delete erin.journey;
  const before=transport.requests.filter(r=>r.method==='turn/start').length;
  await office.send(erin.id,'안녕');
  await office.send(erin.id,'현재 상황을 간결하게 알려줘');
  assert.equal(erin.workLogs?.length,2);
  assert.deepEqual(erin.workLogs!.map(l=>l.request),['안녕','현재 상황을 간결하게 알려줘']);
  assert.ok(erin.workLogs!.every(l=>l.status==='completed' && l.items.length<=2 && !l.readAt));
  assert.equal(transport.requests.filter(r=>r.method==='turn/start').length-before,2);
  office.save();
  const restored=new Office(path.join(dir,'data'),new FakeCodex(),async()=>{},project);
  assert.deepEqual(restored.member(erin.id).workLogs,erin.workLogs);
});

test('selected role onboards immediately before handoff and waits without counting a work command', async()=>{
  const {office,transport,project,dir}=await fixture();
  office.state.officeProject=project;
  const handoff=path.join(project,'selected-handoff.md');writeFileSync(handoff,'이전 업무 상황: API 완료, 화면 검토 대기');
  for(const [index, profile] of office.roleProfiles().entries()) {
    const d=office.createDepartment(`역할 검증 ${index + 1}`,project);
    const m=office.hire(d.id,'역할 검증',profile.name,'one','project','developer',{gender:'female',style:1},handoff,undefined,undefined,profile.id);
    for(let i=0;i<500&&!m.hasOnboarded;i++)await new Promise(r=>setTimeout(r,10));
    assert.equal(m.hasOnboarded,true);assert.equal(m.status,'idle');assert.equal(m.instructionCount,0);
    assert.equal(m.workLogs?.length || 0,0);
    const turn=transport.requests.filter(r=>r.method==='turn/start'&&r.params.threadId===m.threadId).at(-1)!;
    const input=turn.params.input[0].text;
    assert.ok(input.indexOf('<role_profile>')<input.indexOf('<previous_handoff>'));
    assert.ok(input.includes(profile.text));assert.match(input,/API 완료/);assert.match(input,/새로운 업무 지시를 기다리/);
    assert.equal(turn.params.sandboxPolicy.type,'readOnly');
    const start=transport.requests.find(r=>r.method==='thread/start'&&r.params.developerInstructions.includes(profile.text));assert.ok(start);
  }
  office.save();const restored=new Office(path.join(dir,'data'),new FakeCodex(),async()=>{},project);
  assert.deepEqual(restored.state.members.at(-1)?.roleProfile,office.state.members.at(-1)?.roleProfile);
});

test('role-only hires onboard without a handoff and unknown role IDs do not create members', async()=>{
  const {office,d,project}=await fixture();office.state.officeProject=project;
  const before=office.state.members.length;
  assert.throws(()=>office.hire(d.id,'잘못된 역할','개발','one','project','developer',undefined,undefined,undefined,undefined,'missing'),/역할/);
  assert.equal(office.state.members.length,before);
  const m=office.hire(d.id,'신입','프론트엔드 개발자','one','project','developer',undefined,undefined,undefined,undefined,'frontend');
  for(let i=0;i<500&&!m.hasOnboarded;i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(m.hasOnboarded,true);assert.equal(m.status,'idle');assert.equal(m.instructionCount,0);
});


test("handoffs over 200KB import intact and onboard without truncation", async () => {
  const {office,d,dir,transport}=await fixture();
  const file=path.join(dir,'large-handoff.md');
  const text='# 인수인계\n'+'핵심 작업 기록입니다.\n'.repeat(14000)+'\n마지막 복구 조건';
  assert.ok(Buffer.byteLength(text,'utf8')>200000);writeFileSync(file,text);
  assert.equal(office.readHandoff(file).text,text);
  const hired=office.hire(d.id,'큰 자료 담당','개발','one','project','developer',undefined,file);
  for(let i=0;i<100&&hired.status!=='idle';i++)await new Promise(r=>setImmediate(r));
  assert.equal(hired.status,'idle');assert.equal(hired.previousHandoff!.text,text);
  assert.equal(readFileSync(hired.previousHandoff!.path,'utf8'),text);
  assert.ok(transport.requests.some(r=>r.method==='turn/start'&&r.params.input[0].text.includes(text)));
});

test('unverified final answers and work interrupted by app restart leave persistent attention results', async () => {
  const {office,transport,m,dir,project}=await fixture();delete m.journey;transport.hold=true;
  const task=office.send(m.id,'화면 검증');
  for(let i=0;i<500&&!transport.requests.some(r=>r.method==='turn/start');i++)await new Promise(r=>setTimeout(r,5));
  transport.complete(m.threadId!,'turn-1','코드는 수정했습니다. 브라우저 시각 검증은 미검증입니다.');
  await task;
  assert.equal(m.workResults?.[0].kind,'attention');
  office.acknowledgeWorkResults(m.id,m.workResults!.map(result=>result.id));
  assert.equal(m.workResults?.length,0);
  m.status='working';office.save();
  const restored=new Office(path.join(dir,'data'),new FakeCodex(),async()=>{},project);
  assert.equal(restored.member(m.id).workResults?.[0].kind,'attention');
  assert.match(restored.member(m.id).workResults![0].summary,/중단/);
});

test('cancelling session preparation ends its work once and a late connection is reused without replaying the cancelled instruction',async()=>{
  const {office,transport,m}=await fixture();delete m.journey;m.threadId='existing-thread';
  let reply!:(value:any)=>void;
  const original=transport.request.bind(transport);
  transport.request=async(method,params)=>method==='thread/resume'?new Promise(resolve=>{reply=resolve;}):original(method,params);
  const work=office.send(m.id,'취소할 업무');const rejected=assert.rejects(work,/중지/);
  for(let i=0;i<200&&!reply;i++)await new Promise(r=>setTimeout(r,5));
  assert.ok(m.progress?.connecting);assert.equal(m.instructionCount,0);
  await office.interrupt(m.id);await rejected;
  assert.equal(m.workLogs?.[0].status,'interrupted');assert.equal(m.status,'error');
  reply({thread:{id:'existing-thread'}});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(m.instructionCount,0);
  await office.send(m.id,'새 업무');
  assert.equal(m.instructionCount,1);assert.equal(m.workLogs?.length,2);assert.equal(m.threadId,'existing-thread');
  assert.equal(transport.requests.filter(r=>r.method==='turn/start').length,1);
});

test('connection deadline unlocks the member, preserves queued work and reuses a late connection only for new instructions',async t=>{
  const {office,transport,m}=await fixture();delete m.journey;m.threadId='stalled-thread';
  let reply!:(value:any)=>void;let resumes=0;
  const original=transport.request.bind(transport);
  transport.request=async(method,params)=>{
    if(method==='thread/resume'){resumes++;return new Promise(resolve=>{reply=resolve;});}
    return original(method,params);
  };
  t.mock.timers.enable({apis:['setTimeout']});
  const work=office.send(m.id,'연결 후에만 실행할 원래 지시');
  const rejected=assert.rejects(work,/세션 연결 대기 한도/);
  for(let i=0;i<30&&!reply;i++)await new Promise(resolve=>setImmediate(resolve));
  office.queueMessage(m.id,'나중에 보존할 예약');
  t.mock.timers.tick(90001);await rejected;
  assert.equal(m.status,'error');assert.equal(m.progress,undefined);assert.equal(m.instructionCount,0);
  assert.equal(m.workLogs?.[0].status,'failed');assert.equal(m.queuedMessages?.[0].text,'나중에 보존할 예약');
  assert.ok(m.messages.some(msg=>msg.text==='연결 후에만 실행할 원래 지시'));
  await assert.rejects(office.send(m.id,'늦은 연결 전의 재시도'),/세션 연결 대기 한도/);
  assert.equal(resumes,1);
  reply({thread:{id:'stalled-thread'}});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(m.status,'idle');assert.equal(m.error,undefined);assert.equal(m.instructionCount,0);
  assert.equal(transport.requests.filter(r=>r.method==='turn/start').length,0);
  office.queueMessage(m.id,undefined);t.mock.timers.reset();
  await office.send(m.id,'새로 승인된 지시');
  assert.equal(m.instructionCount,1);assert.equal(resumes,1);assert.equal(m.threadId,'stalled-thread');
});

test('existing departments snapshot legacy To-Do once while new departments in the same folder start independently',async()=>{
  const {office,transport,d,project,dir}=await fixture();
  const other=office.createDepartment('같은 폴더 부서',project);
  delete d.todoStorage;delete other.todoStorage;
  writeFileSync(path.join(project,'To-Do.md'),'기존 목록');office.save();
  const restored=new Office(path.join(dir,'data'),transport,async()=>{},project);
  const a=restored.readDepartmentTodo(d.id),b=restored.readDepartmentTodo(other.id);
  assert.equal(a.text,'기존 목록');assert.equal(b.text,'기존 목록');assert.notEqual(a.path,b.path);
  restored.saveDepartmentTodo(d.id,'A 전용',a.text);
  assert.equal(restored.readDepartmentTodo(other.id).text,'기존 목록');
  const created=restored.createDepartment('새 부서',project);
  assert.equal(restored.readDepartmentTodo(created.id).text,'');
  restored.saveDepartmentTodo(created.id,'신규 전용',null);
  restored.updateDepartment(d.id,'A 이름 변경',project);
  assert.equal(restored.readDepartmentTodo(d.id).path,a.path);
  writeFileSync(path.join(project,'To-Do.md'),'루트 외부 수정');restored.save();
  const reloaded=new Office(path.join(dir,'data'),new FakeCodex(),async()=>{},project);
  assert.equal(reloaded.readDepartmentTodo(d.id).text,'A 전용');
  assert.equal(reloaded.readDepartmentTodo(other.id).text,'기존 목록');
  assert.equal(reloaded.readDepartmentTodo(created.id).text,'신규 전용');
  assert.equal(readFileSync(path.join(project,'To-Do.md'),'utf8'),'루트 외부 수정');
});

test("changing a staffed department rebinds its existing work threads and keeps their history", async () => {
  const { office, transport, d, m, dir, project } = await fixture();
  const nextProject = path.join(dir, "next-project");
  mkdirSync(nextProject);
  const oldFolder = realpathSync(project), nextFolder = realpathSync(nextProject);
  writeFileSync(path.join(project, "AGENTS.md"), "이전 프로젝트 규칙");
  writeFileSync(path.join(nextProject, "AGENTS.md"), "새 프로젝트 규칙");
  const manager = office.hire(d.id, "팀장", "팀장", "one", "project", "manager");
  const accountant = office.hire(d.id, "경리", "경리", "one", "project", "accountant");
  const otherDept = office.createDepartment("별도 부서", project);
  const other = office.hire(otherDept.id, "별도 팀원", "개발자", "one");
  for (const member of [m, manager, accountant, other]) {
    delete member.journey;
    await office.send(member.id, "[이전 작업 파일](./README.md)");
  }
  const ids = [m, manager, accountant, other].map(member => member.threadId);
  const routine = office.saveRoutine(m.id, { time: "09:00", text: "새 폴더에서 매일 업무", enabled: true });
  const todo = office.saveDepartmentTodo(d.id, "이전 폴더의 To-Do", null);
  const request = transport.request.bind(transport);
  transport.request = async (method, params) => {
    const result = await request(method, params);
    if (method !== "thread/unsubscribe") return result;
    queueMicrotask(() => transport.emit("notification", { method: "thread/closed", params: { threadId: params.threadId } }));
    return { status: "unsubscribed" };
  };

  const start = transport.requests.length;
  office.updateDepartment(d.id, d.name, nextProject);
  assert.equal(m.messages.find(message => message.role === "user")?.projectPath, oldFolder);
  assert.equal(m.routines?.[0].id, routine.id);
  assert.equal(readFileSync(todo.path, "utf8"), "이전 폴더의 To-Do");
  assert.equal(office.readDepartmentTodo(d.id).exists, false);
  await office.send(manager.id, "새 폴더에서 팀장 업무");
  await office.runDueRoutines(() => Date.parse("2026-12-08T12:00:00+09:00"));
  await office.send(accountant.id, "공용 경리 업무");
  await office.send(other.id, "별도 부서 업무");
  assert.deepEqual([m, manager, accountant, other].map(member => member.threadId), ids);

  const calls = transport.requests.slice(start);
  for (const threadId of ids.slice(0, 2)) {
    const work = calls.filter(call => call.params.threadId === threadId);
    assert.deepEqual(work.map(call => call.method), ["thread/unsubscribe", "thread/resume", "turn/start"]);
    const resume = work[1].params, turn = work[2].params;
    assert.equal(resume.cwd, nextFolder);
    assert.ok(resume.developerInstructions.includes(nextFolder));
    assert.deepEqual(resume.runtimeWorkspaceRoots, [nextFolder]);
    assert.equal(turn.cwd, nextFolder);
    assert.deepEqual(turn.runtimeWorkspaceRoots, [nextFolder]);
    assert.deepEqual(turn.sandboxPolicy.writableRoots, [nextFolder]);
    assert.match(turn.input[0].text, /새 프로젝트 규칙/);
    assert.doesNotMatch(turn.input[0].text, /이전 프로젝트 규칙/);
  }
  for (const threadId of ids.slice(2)) {
    const work = calls.filter(call => call.params.threadId === threadId);
    assert.deepEqual(work.map(call => call.method), ["turn/start"]);
    assert.equal(work[0].params.cwd, threadId === accountant.threadId ? project : oldFolder);
  }
  const restored = new Office(office.dataDir, new FakeCodex(), async () => {}, project);
  assert.equal(restored.department(d.id).projectPath, nextFolder);
  assert.equal(restored.member(m.id).threadId, ids[0]);
  assert.equal(restored.member(m.id).messages.find(message => message.role === "user")?.projectPath, oldFolder);
});

test("only active work in the affected department blocks a folder change", async () => {
  const { office, transport, d, m, dir, project } = await fixture();
  const nextProject = path.join(dir, "next-project");
  mkdirSync(nextProject);
  delete m.journey;
  transport.hold = true;
  const active = office.send(m.id, "현재 업무");
  await new Promise(resolve => setImmediate(resolve));
  assert.throws(() => office.updateDepartment(d.id, "새 이름", nextProject), /진행 중인 업무/);
  assert.equal(d.projectPath, realpathSync(project));
  assert.equal(d.name, "제품 개발");
  office.updateDepartment(d.id, "새 이름", project);
  const other = office.createDepartment("별도 부서", project);
  office.updateDepartment(other.id, other.name, nextProject);
  transport.complete(m.threadId!, "turn-1", "완료했습니다.");
  await active;
  office.updateDepartment(d.id, d.name, nextProject);
  assert.equal(d.projectPath, realpathSync(nextProject));
});

test('department guidelines link the project file and refresh existing sessions on the next instruction',async()=>{
  const {office,transport,d,m,project}=await fixture();delete m.journey;
  assert.equal(office.readDepartmentGuidelines(d.id).exists,false);
  const file=office.saveDepartmentGuidelines(d.id,'# 지침\n첫 번째 규칙',null);
  assert.equal(file.path,path.join(realpathSync(project),'AGENTS.md'));
  const shared=office.createDepartment('같은 프로젝트 지침',project);
  assert.equal(office.readDepartmentGuidelines(shared.id).text,file.text);
  await office.send(m.id,'첫 업무');const thread=m.threadId;
  writeFileSync(file.path,'# 지침\n외부에서 갱신한 새 규칙');
  await office.send(m.id,'두 번째 업무');
  const turns=transport.requests.filter(r=>r.method==='turn/start');
  assert.match(turns[0].params.input[0].text,/첫 번째 규칙/);
  assert.match(turns[1].params.input[0].text,/외부에서 갱신한 새 규칙/);
  assert.ok(!turns[1].params.input[0].text.includes('첫 번째 규칙'));
  assert.equal(m.threadId,thread);assert.equal(m.instructionCount,2);
  assert.throws(()=>office.readDepartmentGuidelines('invalid-department'),/부서/);
});

test('guidelines follow the actual work project for department members and shared Erin',async()=>{
  const {office,transport,d,project,dir}=await fixture();
  office.saveDepartmentGuidelines(d.id,'Office 전용 규칙',null);
  const second=path.join(dir,'other-guideline-project');mkdirSync(second);
  const other=office.createDepartment('다른 프로젝트 부서',second);
  assert.equal(office.readDepartmentGuidelines(other.id).exists,false);
  office.saveDepartmentGuidelines(other.id,'다른 프로젝트 전용 규칙',null);
  const worker=office.hire(other.id,'부서 담당','개발','one');delete worker.journey;
  await office.send(worker.id,'업무');
  const erin=office.linkErin('guidelines-erin-thread',project,[]);delete erin.journey;
  await office.send(erin.id,'Office 업무');
  const turns=transport.requests.filter(r=>r.method==='turn/start');
  assert.match(turns[0].params.input[0].text,/다른 프로젝트 전용 규칙/);
  assert.ok(!turns[0].params.input[0].text.includes('Office 전용 규칙'));
  assert.match(turns[1].params.input[0].text,/Office 전용 규칙/);
  assert.ok(!turns[1].params.input[0].text.includes('다른 프로젝트 전용 규칙'));
});

test('full user prompts persist separately from journal summaries, including connection failures',async()=>{
  const {office,transport,m,dir,project}=await fixture();delete m.journey;
  const prompt='# 사용자 지시\n\n'+'긴 요구사항을 원문 그대로 보관합니다. '.repeat(20)+'\n마지막 줄';
  await office.send(m.id,prompt);
  assert.equal(m.workLogs![0].prompt,prompt);assert.ok(m.workLogs![0].request.length<=150);
  const original=transport.request.bind(transport);
  transport.request=async(method,params)=>{if(method==='thread/resume')throw new Error('연결 오류');return original(method,params);};
  m.threadId='journal-failure-thread';
  const failed='연결 실패 전에도 보존할 전문\n두 번째 줄';
  await assert.rejects(office.send(m.id,failed),/연결 오류/);
  assert.equal(m.workLogs![1].prompt,failed);assert.equal(m.workLogs![1].status,'failed');
  office.save();const restored=new Office(path.join(dir,'data'),new FakeCodex(),async()=>{},project);
  assert.deepEqual(restored.member(m.id).workLogs!.map(log=>log.prompt),[prompt,failed]);
});

test('accountant guidelines read and edit the Office project rather than the selected department project',async()=>{
  const {office,dir,project}=await fixture();
  const second=path.join(dir,'accountant-other-project');mkdirSync(second);
  const other=office.createDepartment('다른 부서',second);
  office.saveDepartmentGuidelines(other.id,'# 다른 부서 규칙',null);
  const current=office.readAccountantGuidelines();
  assert.equal(current.path,path.join(realpathSync(project),'AGENTS.md'));assert.equal(current.exists,false);
  const saved=office.saveAccountantGuidelines('# 경리 Office 규칙',null);
  assert.equal(saved.text,'# 경리 Office 규칙');assert.equal(office.readDepartmentGuidelines(other.id).text,'# 다른 부서 규칙');
  writeFileSync(saved.path,'# 외부 수정');
  assert.throws(()=>office.saveAccountantGuidelines('덮어쓰기',saved.text),/변경되었습니다/);
  assert.equal(office.readAccountantGuidelines().text,'# 외부 수정');
});

test('lounge confirmation preserves concurrent completions and source journals; shared note and per-member composer height persist',async()=>{
 const {office,m,dir,project}=await fixture();delete m.journey;
 await office.send(m.id,'첫 구현');
 const first=office.state.loungeCompletions!.map(i=>i.id);assert.equal(first.length,1);
 assert.equal(office.state.loungeCompletions![0].summary,'확인했습니다.');
 assert.equal(office.state.loungeCompletions![0].messageId,m.messages.find(message=>message.text==='첫 구현')?.id);
 office.state.loungeCompletions![0].at-=86_400_000;
 office.save();
 const restoredBeforeAck=new Office(path.join(dir,'data'),new FakeCodex(),async()=>{},project);
 assert.deepEqual(restoredBeforeAck.state.loungeCompletions?.map(item=>item.id),first);
 await office.send(m.id,'새로 도착한 구현');
 assert.deepEqual(office.state.loungeCompletions?.map(item=>item.messageId),m.messages.filter(message=>message.role==='user').map(message=>message.id));
 office.acknowledgeLoungeCompletions(first);
 assert.equal(office.state.loungeCompletions!.length,1);assert.equal(office.state.loungeCompletions![0].messageId,m.messages.find(message=>message.text==='새로 도착한 구현')?.id);assert.equal(m.workLogs!.length,2);assert.equal(m.workResults!.length,2);
 office.setSharedNote('회사 전체 메모','');assert.throws(()=>office.setSharedNote('오래된 편집',''),/변경되었습니다/);assert.throws(()=>office.setSharedNote('x'.repeat(60001),'회사 전체 메모'),/60,000/);
 office.setComposerHeight(m.id,240);assert.throws(()=>office.setComposerHeight(m.id,600),/64~480/);assert.throws(()=>office.setComposerHeight(m.id,120.5),/64~480/);assert.throws(()=>office.acknowledgeLoungeCompletions([1] as any),/ID/);
 office.acknowledgeLoungeCompletions(office.state.loungeCompletions!.map(i=>i.id));office.save();
 const restored=new Office(path.join(dir,'data'),new FakeCodex(),async()=>{},project);
 assert.deepEqual(restored.state.loungeCompletions,[]);assert.equal(restored.member(m.id).workLogs!.length,2);assert.equal(restored.state.sharedNote!.text,'회사 전체 메모');assert.equal(restored.member(m.id).composerHeight,240);
});

test('lounge guard hiring validates the cast, persists local appearance and click position, and never creates a Codex teammate',async()=>{
 const {office,transport,dir,project}=await fixture();const beforeMembers=office.state.members.length,beforeRequests=transport.requests.length;
 assert.equal(office.state.loungeGuard,undefined);
 const hired=office.hireLoungeGuard({gender:'male',style:1});assert.equal(hired.name,'Jim Halpert');assert.deepEqual(hired.location,{x:905,y:270});
 assert.throws(()=>office.hireLoungeGuard({gender:'male',style:9999}),/캐릭터/);
 assert.throws(()=>office.setLoungeGuardLocation('wrong',{x:600,y:610}),/경비원/);
 assert.throws(()=>office.setLoungeGuardLocation(hired.id,{x:850,y:200}),/빈 라운지 바닥/);
 assert.throws(()=>office.setLoungeGuardLocation(hired.id,{x:NaN,y:100}),/빈 라운지 바닥/);
 office.setLoungeGuardLocation(hired.id,{x:600,y:610});
 const changed=office.hireLoungeGuard({gender:'female',style:0});assert.equal(changed.name,'Pam Beesly');assert.equal(changed.id,hired.id);assert.deepEqual(changed.location,{x:600,y:610});
 assert.equal(office.state.members.length,beforeMembers);assert.equal(transport.requests.length,beforeRequests);assert.equal(office.state.loungeCompletions!.length,0);
 office.save();const restored=new Office(path.join(dir,'data'),new FakeCodex(),async()=>{},project);assert.deepEqual(restored.state.loungeGuard,changed);
});
