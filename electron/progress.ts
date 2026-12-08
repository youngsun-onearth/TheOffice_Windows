import type { Member } from "./types";
export const SLOW_AFTER_MS = 2 * 60 * 1000;
export const STALLED_AFTER_MS = 5 * 60 * 1000;
export interface WorkProgress {
  connecting?: boolean;
  startedAt: number;
  lastProgressAt: number;
  lastSignalAt: number;
  stage: string;
}
export function workHealth(
  member: Pick<Member, "status" | "progress">,
  now = Date.now(),
) {
  const active = ["working", "handoff", "onboarding"].includes(member.status),
    p = member.progress;
  const elapsed = active && p ? Math.max(0, now - p.lastProgressAt) : 0;
  const level =
    active && p
      ? elapsed >= STALLED_AFTER_MS
        ? "stalled"
        : elapsed >= SLOW_AFTER_MS
          ? "slow"
          : "normal"
      : "normal";
  return {
    active,
    level,
    elapsed,
    label:
      p?.connecting
        ? p.stage
        : level === "stalled"
        ? "진전 확인 필요"
        : level === "slow"
          ? "응답 지연"
          : null,
    detail:
      level === "normal"
        ? null
        : `${Math.floor(elapsed / 60000)}분 동안 새 대화·명령 결과·파일 변경을 확인하지 못했습니다. ${p?.stage || "모델 응답 대기"}. 중단된 것으로 확정한 상태는 아닙니다.`,
  };
}

export function workElapsed(member: Pick<Member, "status" | "progress">, now = Date.now()) {
  if (member.status !== "working" || !member.progress) return "";
  const seconds = Math.max(0, Math.floor((now - member.progress.startedAt) / 1000));
  return ` (${Math.floor(seconds / 60)}분 ${String(seconds % 60).padStart(2,"0")}초)`;
}
