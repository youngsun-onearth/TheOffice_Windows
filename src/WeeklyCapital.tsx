import { useEffect, useState } from "react";
import { Coins, RefreshCw, ChevronRight } from "lucide-react";
import type { UsageSnapshot, UsageWindow } from "./api";

import { budgetView, percent } from "./budget";
const resetDate = (at: number) =>
  new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(at);
function resetLabel(window?: UsageWindow | null) {
  return window?.resetsAt
    ? `${resetDate(window.resetsAt)} 초기화`
    : "초기화 시각 미제공";
}
export function useBudgetClock() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export default function WeeklyCapital({
  usage,
  bucketId,
  onBucket,
  onRefresh,
  onDetails,
  detailed = false,
}: {
  usage?: UsageSnapshot;
  bucketId?: string;
  onBucket: (id: string) => void;
  onRefresh: () => void;
  onDetails?: () => void;
  detailed?: boolean;
}) {
  const now = useBudgetClock();
  const { bucket, weekly, remaining, stale, expired } = budgetView(
    usage,
    bucketId,
    now,
  );
  const loading = !usage || usage.status === "loading";
  const windows = [bucket?.primary, bucket?.secondary].filter(
    (w): w is UsageWindow => !!w && w.durationMinutes !== 10080,
  );
  return (
    <section
      className={`weekly-capital ${detailed ? "detailed" : ""} ${stale ? "stale" : ""}`}
      aria-label="주간 Codex 자본"
    >
      <div className="capital-heading">
        <span>
          <Coins size={15} />
          이번 주 자본
        </span>
        <button
          className="capital-refresh"
          aria-label="사용량 새로고침"
          disabled={usage?.refreshing}
          onClick={onRefresh}
        >
          <RefreshCw
            size={12}
            className={usage?.refreshing ? "refresh-spinning" : ""}
          />
        </button>
      </div>
      {(usage?.buckets.length || 0) > 1 && (
        <select
          className="capital-bucket"
          aria-label="사용량 한도 선택"
          value={bucket?.id || ""}
          onChange={(e) => onBucket(e.target.value)}
        >
          {usage?.buckets.map((b) => (
            <option value={b.id} key={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      )}
      <div className="capital-value" aria-live="polite">
        <strong>{remaining === null ? "—" : percent(remaining)}</strong>
        <span>
          {remaining === null
            ? loading
              ? "불러오는 중"
              : expired
                ? "갱신 확인 중"
                : "정보 미제공"
            : "% 남음"}
        </span>
        <small>
          {stale ? "마지막 확인값" : remaining !== null ? "WEEKLY" : ""}
        </small>
      </div>
      <div
        className="capital-coins"
        role="progressbar"
        aria-label="주간 사용량 잔여 비율"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={remaining === null ? undefined : remaining}
        aria-valuetext={
          remaining === null
            ? "잔여량 미확인"
            : `${percent(remaining)}% 남음${stale ? ", 마지막 확인값" : ""}`
        }
      >
        {Array.from({ length: 20 }, (_, i) => (
          <i key={i}>
            <b
              style={{
                height:
                  remaining === null
                    ? "0%"
                    : `${Math.min(1, Math.max(0, remaining / 5 - i)) * 100}%`,
              }}
            />
          </i>
        ))}
      </div>
      <p className="capital-reset">
        {weekly
          ? resetLabel(weekly)
          : loading
            ? "Codex 한도를 확인하고 있어요"
            : "주간 한도 정보가 제공되지 않아요"}
      </p>
      <div className="capital-sharing">모든 부서·팀원이 공유하는 계정 자본</div>
      {usage?.ordinaryUsageAllowed === false && (
        <p className="capital-error">
          Codex에서 기본 사용량 이용을 제한하고 있습니다.
        </p>
      )}
      {detailed && (
        <>
          <p className="capital-explainer">
            Codex의 7일 사용 한도를 100% 자본으로 표시합니다. 업무와 인수인계에
            사용한 양이 함께 반영됩니다.
          </p>
          {windows.map((w, i) => (
            <div className="other-usage-window" key={i}>
              <div>
                <span>
                  {w.durationMinutes
                    ? w.durationMinutes >= 60 && w.durationMinutes % 60 === 0
                      ? `${w.durationMinutes / 60}시간 한도`
                      : `${w.durationMinutes}분 한도`
                    : "추가 한도"}
                </span>
                <strong>
                  {w.resetsAt && w.resetsAt <= now
                    ? "갱신 확인 중"
                    : `${percent(w.remainingPercent)}% 남음`}
                </strong>
              </div>
              <progress max={100} value={w.remainingPercent} />
              <small>{resetLabel(w)}</small>
            </div>
          ))}
          <div className="capital-update-note">
            <span className={stale ? "" : "live-dot"} />
            {usage?.updatedAt
              ? `${new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(usage.updatedAt)} 확인`
              : "아직 확인한 데이터가 없습니다"}
            <span>실시간 이벤트 + 60초 주기 갱신</span>
          </div>
        </>
      )}
      {usage?.error && <p className="capital-error">{usage.error}</p>}
      {onDetails && (
        <button className="capital-details" onClick={onDetails}>
          자본 현황 자세히
          <ChevronRight size={11} />
        </button>
      )}
    </section>
  );
}
