import { test } from "node:test";
import assert from "node:assert/strict";
import { workHealth, SLOW_AFTER_MS, STALLED_AFTER_MS } from "./progress";
test("silence becomes slow after 2 minutes and needs checking after 5, without claiming termination", () => {
  const member = {
    status: "working" as const,
    progress: {
      startedAt: 1000,
      lastProgressAt: 1000,
      lastSignalAt: 1000,
      stage: "모델 응답 대기",
    },
  };
  assert.equal(workHealth(member, 1000 + SLOW_AFTER_MS - 1).level, "normal");
  assert.equal(workHealth(member, 1000 + SLOW_AFTER_MS).label, "응답 지연");
  assert.equal(
    workHealth(member, 1000 + STALLED_AFTER_MS).label,
    "진전 확인 필요",
  );
  assert.match(
    workHealth(member, 1000 + STALLED_AFTER_MS).detail!,
    /확정한 상태는 아닙니다/,
  );
  member.progress.lastSignalAt = 1000 + STALLED_AFTER_MS;
  assert.equal(workHealth(member, 1000 + STALLED_AFTER_MS).level, "stalled");
  member.progress.lastProgressAt = 1000 + STALLED_AFTER_MS;
  assert.equal(workHealth(member, 1000 + STALLED_AFTER_MS).level, "normal");
  for (const status of ["idle", "error", "approval", "retiring"] as const)
    assert.equal(workHealth({ ...member, status }, 1e10).level, "normal");
  assert.equal(workHealth({ status: "working" }, 1e10).level, "normal");
  assert.equal(workHealth(member, 0).elapsed, 0);
});

test('elapsed work time uses the task start and displays minutes and seconds', async () => {
  const {workElapsed}=await import('./progress');
  assert.equal(workElapsed({status:'working',progress:{startedAt:1000,lastProgressAt:60000,lastSignalAt:60000,stage:'대기'}},66000),' (1분 05초)');
  assert.equal(workElapsed({status:'idle'},66000),'');
});
