import { test } from "node:test";
import assert from "node:assert/strict";
import { createJourney, journeyPose, entryPoint } from "./choreography";
import { stations, isWalkable } from "./layout";
test("every seat has a walkable exit and return path; only dismissal packs and carries a box", () => {
  for (const seat of stations) {
    const exit = createJourney("departure", seat.seat, 1000),
      vacation = createJourney("vacation-departure", seat.seat, 1000),
      entry = createJourney("arrival", seat.seat, vacation.endsAt);
    assert.deepEqual(exit.route[0], seat.point);
    assert.deepEqual(exit.route.at(-1), entryPoint);
    assert.deepEqual(entry.route[0], entryPoint);
    assert.deepEqual(entry.route.at(-1), seat.point);
    assert.equal(journeyPose(exit, 1000).phase, "packing");
    assert.equal(journeyPose(exit, exit.walkStartsAt + 1).phase, "walking");
    assert.equal(journeyPose(exit, exit.walkStartsAt + 1).carrying, true);
    assert.equal(journeyPose(exit, exit.endsAt).opacity, 0);
    assert.deepEqual(vacation.route, exit.route);
    assert.equal(vacation.walkStartsAt, vacation.startedAt);
    assert.equal(journeyPose(vacation, vacation.startedAt).phase, "walking");
    assert.equal(journeyPose(vacation, vacation.walkEndsAt).phase, "exiting");
    assert.equal(journeyPose(vacation, vacation.endsAt).opacity, 0);
    assert.equal(journeyPose(entry, entry.startedAt + 400).phase, "greeting");
    assert.equal(journeyPose(entry, entry.walkEndsAt + 100).phase, "greeting");
    assert.equal(journeyPose(entry, entry.endsAt).phase, "settled");
    for (const j of [exit, vacation, entry])
      for (let time = j.startedAt; time <= j.endsAt; time += 10) {
        const pose = journeyPose(j, time);
        assert.ok(
          isWalkable(pose.point),
          `${seat.label} collision at ${time}`,
        );
        if (j !== exit) assert.ok(!pose.packing && !pose.carrying);
      }
  }
});
