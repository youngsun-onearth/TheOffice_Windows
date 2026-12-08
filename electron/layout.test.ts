import { test } from "node:test";
import assert from "node:assert/strict";
import {
  findPath,
  workstation,
  workSeat,
  desks,
  isWalkable,
  ownerHome,
  stations,
  developerSeats,
  type Point,
} from "./layout";
import {
  appearanceFor,
  isAppearance,
  randomAppearance,
  suggestedNames,
} from "./appearance";
test("all rooms connect through real doorways without walking through walls or desks", () => {
  const destinations = [
    { x: 600, y: 420 },
    { x: 380, y: 260 },
    { x: 150, y: 220 },
    { x: 190, y: 600 },
    { x: 400, y: 750 },
    { x: 430, y: 1035 },
    { x: 950, y: 1030 },
  ];
  for (const target of destinations) {
    assert.ok(isWalkable(target), JSON.stringify(target));
    const route = findPath(ownerHome, target);
    assert.ok(route.length, `reachable ${JSON.stringify(target)}`);
    assert.deepEqual(route.at(-1), target);
    let p: Point = ownerHome;
    for (const next of route) {
      const steps = Math.ceil(Math.hypot(next.x - p.x, next.y - p.y));
      for (let i = 0; i <= steps; i++)
        assert.ok(
          isWalkable({
            x: p.x + ((next.x - p.x) * i) / (steps || 1),
            y: p.y + ((next.y - p.y) * i) / (steps || 1),
          }),
          `path collision toward ${JSON.stringify(target)}`,
        );
      p = next;
    }
  }
});
test("furniture, outer boundaries, invalid coordinates and walls reject movement", () => {
  for (const p of [
    { x: 800, y: 190 },
    { x: 500, y: 620 },
    { x: 700, y: 334 },
    { x: 50, y: 900 },
    { x: -1, y: 200 },
    { x: NaN, y: 200 },
    { x: 900, y: Infinity },
  ]) {
    assert.equal(isWalkable(p), false);
    assert.deepEqual(findPath(ownerHome, p), []);
  }
});
test("new 11-seat floor plan preserves reserved manager/reception seat identities", () => {
  assert.equal(developerSeats.length, 11);
  assert.equal(new Set(stations.map((s) => s.seat)).size, 13);
  assert.equal(stations.find((s) => s.seat === 8)?.label, "MICHAEL");
  assert.equal(stations.find((s) => s.seat === 9)?.label, "ERIN");
});
test("appearance validation, stable migration, reroll and gender-specific name suggestions", () => {
  assert.equal(isAppearance({ gender: "female", style: 2 }), true);
  for (const a of [
    null,
    { gender: "male", style: 999 },
    { gender: "unknown", style: 0 },
    { gender: "male", style: 1.5 },
  ])
    assert.equal(isAppearance(a), false);
  assert.deepEqual(
    appearanceFor("existing-worker"),
    appearanceFor("existing-worker"),
  );
  for (const gender of ["male", "female"] as const) {
    for (let i = 0; i < 20; i++) {
      const a = randomAppearance(gender, 1);
      assert.equal(a.gender, gender);
      assert.notEqual(a.style, 1);
      assert.ok(isAppearance(a));
    }
    assert.ok(suggestedNames(gender).length >= 6);
  }
  assert.deepEqual(suggestedNames("female", "서연"), ["서연"]);
  assert.equal(suggestedNames("male", "서연").length, 0);
});

test("expanded cast identities preserve the original eight and map every selectable character to a unique sprite", async () => {
  const { castCatalog, castByGender, castCharacter } = await import("./cast");
  assert.equal(castCatalog.length, 48);
  assert.equal(new Set(castCatalog.map((c) => c.name)).size, 48);
  assert.equal(
    castCharacter({ gender: "male", style: 0 }).name,
    "Michael Scott",
  );
  assert.equal(
    castCharacter({ gender: "female", style: 1 }).name,
    "Erin Hannon",
  );
  for (const gender of ["male", "female"] as const)
    for (let style = 0; style < castByGender[gender].length; style++) {
      assert.equal(isAppearance({ gender, style }), true);
      const c = castCharacter({ gender, style });
      assert.ok(c.sheet >= 0 && c.sheet < 6);
      assert.ok(c.column >= 0 && c.column < 8);
    }
  assert.equal(
    isAppearance({ gender: "female", style: castByGender.female.length }),
    false,
  );
  assert.equal(
    new Set(castCatalog.map((c) => `${c.sheet}:${c.column}`)).size,
    48,
  );
});

test("each workstation faces its desk from the assigned edge", () => {
  const directions = ["front", "right", "left", "front", "right", "left", "front", "back", "back", "back", "left", "right", "left"];
  for (const station of stations) {
    const w = workstation(station.seat), chair = workSeat(station.seat);
    assert.equal(w.facing, directions[station.seat]);
    if (w.facing === "right") assert.ok(chair.x < w.keyboard.x && w.keyboard.x < w.monitor.x);
    if (w.facing === "left") assert.ok(chair.x > w.keyboard.x && w.keyboard.x > w.monitor.x);
    if (w.facing === "back") assert.ok(chair.y > w.keyboard.y && w.keyboard.y > w.monitor.y);
    if (w.facing === "front") assert.ok(w.keyboard.y < w.monitor.y);
    const desk = desks.find(d => d.seat === station.seat);
    if (desk) {
      assert.ok(w.keyboard.x >= desk.x && w.keyboard.x <= desk.x + desk.w);
      assert.ok(w.keyboard.y >= desk.y - 14 && w.keyboard.y <= desk.y + desk.h);
    }
  }
});
