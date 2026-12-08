import type { UsageSnapshot } from "../electron/types";

export function budgetView(
  usage: UsageSnapshot | undefined,
  bucketId?: string,
  now = Date.now(),
) {
  const bucket =
    usage?.buckets.find((b) => b.id === bucketId) ||
    usage?.buckets.find((b) => b.id === "codex") ||
    usage?.buckets[0];
  const weekly = [bucket?.primary, bucket?.secondary].find(
    (w) => w?.durationMinutes === 7 * 24 * 60,
  );
  const expired = !!weekly?.resetsAt && weekly.resetsAt <= now;
  const stale =
    usage?.status === "stale" ||
    (!!usage?.updatedAt && now - usage.updatedAt > 150000);
  return {
    bucket,
    weekly,
    expired,
    stale,
    remaining: weekly && !expired ? weekly.remainingPercent : null,
  };
}
export const percent = (value: number) =>
  new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 1 }).format(value);
