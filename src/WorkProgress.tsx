import { useEffect, useState } from "react";
import { Clock3, CircleAlert } from "lucide-react";
import type { Member } from "./api";
import { workHealth } from "../electron/progress";
export function useWorkClock(active = true) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}
export default function WorkProgress({
  member,
  now,
}: {
  member: Member;
  now: number;
}) {
  const health = workHealth(member, now),
    p = member.progress;
  if (!health.active || !p) return null;
  return (
    <div
      className={`work-progress ${health.level}`}
      role="status"
      aria-label="업무 진행 상태"
    >
      {health.level === "stalled" ? (
        <CircleAlert size={15} />
      ) : (
        <Clock3 size={15} />
      )}
      <div>
        <strong>{health.label || p.stage}</strong>
        <span>
          마지막 진행{" "}
          {new Date(p.lastProgressAt).toLocaleTimeString("ko-KR", {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          })}{" "}
          · {Math.floor(health.elapsed / 60000)}분{" "}
          {Math.floor(health.elapsed / 1000) % 60}초 전
        </span>
        {health.detail && (
          <p>{health.detail} 아래 중지 버튼으로 작업을 멈출 수 있습니다.</p>
        )}
      </div>
    </div>
  );
}
