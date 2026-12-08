import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { UsageTracker } from "./usage";
import { budgetView } from "../src/budget";

const reset = Math.floor(Date.now() / 1000) + 86400;
const window = (
  usedPercent: number,
  windowDurationMins: number | null = 10080,
  resetsAt: number | null = reset,
) => ({ usedPercent, windowDurationMins, resetsAt });
const bucket = (
  primary: any = window(20),
  secondary: any = null,
  limitId = "codex",
) => ({ limitId, primary, secondary });
class UsageTransport extends EventEmitter {
  calls = 0;
  response: any = { rateLimits: bucket(), ordinaryUsageAllowed: true };
  error?: string;
  deferred?: (value: any) => void;
  delay = false;
  async request() {
    this.calls++;
    if (this.error) throw new Error(this.error);
    if (this.delay)
      return new Promise((r) => {
        this.deferred = r;
      });
    return this.response;
  }
  respond() {}
}
test("weekly capital uses the reported 7-day window, including a weekly primary window", async () => {
  const transport = new UsageTransport();
  const usage = new UsageTracker(transport, () => {});
  await usage.refresh();
  const view = budgetView(usage.snapshot);
  assert.equal(usage.snapshot.status, "available");
  assert.equal(view.remaining, 80);
  assert.equal(view.weekly?.resetsAt, reset * 1000);
  assert.equal(usage.snapshot.ordinaryUsageAllowed, true);
  transport.response = { rateLimits: bucket(window(85, 300), window(39.5)) };
  await usage.refresh();
  assert.equal(
    budgetView(usage.snapshot).remaining,
    60.5,
    "5-hour primary must never be confused with a weekly limit",
  );
});
test("sparse streaming events retain null metadata and other model buckets", async () => {
  const transport = new UsageTransport();
  transport.response = {
    rateLimitsByLimitId: {
      codex: bucket(),
      review: bucket(window(70), null, "review"),
    },
  };
  const usage = new UsageTracker(transport, () => {});
  await usage.refresh();
  usage.notification({
    limitId: "codex",
    primary: window(31, null, null),
    secondary: null,
  });
  assert.equal(budgetView(usage.snapshot).remaining, 69);
  assert.equal(budgetView(usage.snapshot).weekly?.resetsAt, reset * 1000);
  usage.notification({
    limitId: "review",
    primary: window(90),
    secondary: null,
  });
  assert.equal(budgetView(usage.snapshot).remaining, 69);
  assert.equal(budgetView(usage.snapshot, "review").remaining, 10);
});
test("unavailable and failed usage reads never fabricate a weekly balance", async () => {
  const transport = new UsageTransport();
  transport.error = "API key account has no quota";
  const usage = new UsageTracker(transport, () => {});
  await usage.refresh();
  assert.equal(usage.snapshot.status, "unavailable");
  assert.equal(budgetView(usage.snapshot).remaining, null);
  transport.error = undefined;
  await usage.refresh();
  transport.error = "network";
  await usage.refresh();
  assert.equal(usage.snapshot.status, "stale");
  assert.equal(budgetView(usage.snapshot).remaining, 80);
  assert.equal(budgetView(usage.snapshot).stale, true);
  transport.error = undefined;
  transport.response = { rateLimits: bucket(window(10, 300)) };
  await usage.refresh();
  assert.equal(
    budgetView(usage.snapshot).remaining,
    null,
    "unknown weekly limit is not 100% or 0%",
  );
  transport.response = { rateLimits: bucket(window(10, null)) };
  await usage.refresh();
  assert.equal(budgetView(usage.snapshot).remaining, null);
});
test("overlapping refreshes coalesce; a newer streaming value survives an older poll", async () => {
  const transport = new UsageTransport();
  const usage = new UsageTracker(transport, () => {});
  await usage.refresh();
  transport.delay = true;
  const first = usage.refresh(),
    second = usage.refresh();
  assert.equal(first, second);
  assert.equal(transport.calls, 2);
  usage.notification({ limitId: "codex", primary: window(40) });
  transport.deferred!({ rateLimits: bucket(window(21)) });
  await first;
  assert.equal(budgetView(usage.snapshot).remaining, 60);
  assert.equal(usage.snapshot.refreshing, false);
});
test("disconnect and account reset invalidate in-flight reads and preserve honest reset state", async () => {
  const transport = new UsageTransport();
  const usage = new UsageTracker(transport, () => {});
  await usage.refresh();
  transport.delay = true;
  const pending = usage.refresh();
  usage.disconnected();
  transport.deferred!({ rateLimits: bucket(window(5)) });
  await pending;
  assert.equal(usage.snapshot.status, "stale");
  assert.equal(budgetView(usage.snapshot).remaining, 80);
  usage.reset();
  assert.equal(usage.snapshot.buckets.length, 0);
  assert.equal(budgetView(usage.snapshot).remaining, null);
  transport.delay = false;
  transport.response = {
    rateLimits: bucket(window(95, 10080, 1)),
    ordinaryUsageAllowed: false,
  };
  await usage.refresh();
  assert.equal(budgetView(usage.snapshot).expired, true);
  assert.equal(budgetView(usage.snapshot).remaining, null);
  assert.equal(
    usage.snapshot.ordinaryUsageAllowed,
    false,
    "a reset time does not imply account recovery",
  );
});
