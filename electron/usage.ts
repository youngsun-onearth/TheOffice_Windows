import type { CodexTransport } from "./codex";
import type { UsageBucket, UsageSnapshot, UsageWindow } from "./types";

function windowSnapshot(value: any): UsageWindow | null {
  if (
    !value ||
    typeof value.usedPercent !== "number" ||
    !Number.isFinite(value.usedPercent)
  )
    return null;
  const usedPercent = Math.max(0, Math.min(100, value.usedPercent));
  return {
    usedPercent,
    remainingPercent: 100 - usedPercent,
    durationMinutes:
      typeof value.windowDurationMins === "number" &&
      value.windowDurationMins > 0
        ? value.windowDurationMins
        : null,
    resetsAt:
      typeof value.resetsAt === "number" &&
      value.resetsAt > 0 &&
      Number.isFinite(value.resetsAt)
        ? value.resetsAt * 1000
        : null,
  };
}

export class UsageTracker {
  snapshot: UsageSnapshot = {
    status: "loading",
    buckets: [],
    refreshing: false,
    ordinaryUsageAllowed: null,
  };
  private inFlight?: Promise<void>;
  private epoch = 0;
  private revision = 0;
  constructor(
    private codex: CodexTransport,
    private changed: () => void,
  ) {}
  reset() {
    this.epoch++;
    this.inFlight = undefined;
    this.snapshot = {
      status: "loading",
      buckets: [],
      refreshing: false,
      ordinaryUsageAllowed: null,
    };
    this.changed();
  }
  disconnected() {
    this.epoch++;
    this.inFlight = undefined;
    this.snapshot = {
      ...this.snapshot,
      status: this.snapshot.updatedAt ? "stale" : "unavailable",
      refreshing: false,
      error: "Codex 연결이 끊겼습니다. 마지막으로 확인한 값입니다.",
    };
    this.changed();
  }
  refresh(): Promise<void> {
    if (this.inFlight) return this.inFlight;
    const epoch = this.epoch,
      revision = this.revision;
    this.snapshot = { ...this.snapshot, refreshing: true };
    this.changed();
    const task = (async () => {
      try {
        const response = await this.codex.request("account/rateLimits/read", {
          excludeResetCreditDetails: true,
        });
        if (epoch !== this.epoch) return;
        const raw = response.rateLimitsByLimitId || {};
        const buckets: UsageBucket[] = Object.entries(raw)
          .filter(([, value]) => value && typeof value === "object")
          .map(([id, value]) => this.bucket(id, value));
        if (response.rateLimits) {
          const id = response.rateLimits.limitId || "codex";
          if (!buckets.some((b) => b.id === id))
            buckets.unshift(this.bucket(id, response.rateLimits));
        }
        // A rolling update received during this request is newer than this poll's response.
        if (revision !== this.revision) return;
        this.snapshot = {
          status: buckets.some((b) => b.primary || b.secondary)
            ? "available"
            : "unavailable",
          buckets,
          refreshing: false,
          updatedAt: Date.now(),
          ordinaryUsageAllowed:
            typeof response.ordinaryUsageAllowed === "boolean"
              ? response.ordinaryUsageAllowed
              : null,
          ...(!buckets.some((b) => b.primary || b.secondary)
            ? { error: "이 계정에서 사용량 한도 정보를 제공하지 않습니다." }
            : {}),
        };
      } catch (error) {
        if (epoch !== this.epoch || revision !== this.revision) return;
        this.snapshot = {
          ...this.snapshot,
          status: this.snapshot.updatedAt ? "stale" : "unavailable",
          error: `사용량을 불러오지 못했습니다: ${(error as Error).message}`,
        };
      } finally {
        if (epoch === this.epoch) {
          this.snapshot = { ...this.snapshot, refreshing: false };
          this.inFlight = undefined;
          this.changed();
        }
      }
    })();
    this.inFlight = task;
    return task;
  }
  private bucket(id: string, raw: any): UsageBucket {
    return {
      id,
      name:
        typeof raw.limitName === "string" && raw.limitName
          ? raw.limitName
          : id === "codex"
            ? "Codex"
            : id,
      primary: windowSnapshot(raw.primary),
      secondary: windowSnapshot(raw.secondary),
    };
  }
  notification(raw: any) {
    if (!raw || typeof raw !== "object") return;
    // Missing IDs in sparse notifications must not overwrite another model's quota.
    const id =
      raw.limitId ||
      (this.snapshot.buckets.length === 1
        ? this.snapshot.buckets[0].id
        : undefined);
    if (!id) {
      void this.refresh();
      return;
    }
    const existing = this.snapshot.buckets.find((b) => b.id === id);
    const incoming = this.bucket(id, raw);
    const bucket = {
      ...incoming,
      name: raw.limitName || existing?.name || incoming.name,
      primary: this.mergeWindow(existing?.primary, incoming.primary),
      secondary: this.mergeWindow(existing?.secondary, incoming.secondary),
    };
    if (!bucket.primary && !bucket.secondary) return;
    this.revision++;
    this.snapshot = {
      ...this.snapshot,
      status: "available",
      error: undefined,
      updatedAt: Date.now(),
      buckets: [...this.snapshot.buckets.filter((b) => b.id !== id), bucket],
    };
    this.changed();
  }
  private mergeWindow(
    existing: UsageWindow | null | undefined,
    incoming: UsageWindow | null,
  ): UsageWindow | null {
    if (!incoming) return existing || null;
    return {
      ...incoming,
      durationMinutes:
        incoming.durationMinutes ?? existing?.durationMinutes ?? null,
      resetsAt: incoming.resetsAt ?? existing?.resetsAt ?? null,
    };
  }
}
