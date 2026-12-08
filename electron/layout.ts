import type { Position } from "./types";
export type Point = { x: number; y: number };
export type Rect = Point & { w: number; h: number };
export const WORLD = 1120;
export const ownerHome: Point = { x: 820, y: 260 };
export const developerSeats = [0, 1, 2, 3, 4, 5, 6, 7, 10, 11, 12];
export const stations: {
  seat: number;
  point: Point;
  position: Position;
  label: string;
}[] = [
  { seat: 0, point: { x: 485, y: 475 }, position: "developer", label: "JIM" },
  { seat: 1, point: { x: 360, y: 685 }, position: "developer", label: "PAM" },
  {
    seat: 2,
    point: { x: 625, y: 685 },
    position: "developer",
    label: "DWIGHT",
  },
  { seat: 3, point: { x: 790, y: 475 }, position: "developer", label: "ANDY" },
  {
    seat: 4,
    point: { x: 675, y: 565 },
    position: "developer",
    label: "PHYLLIS",
  },
  {
    seat: 5,
    point: { x: 935, y: 685 },
    position: "developer",
    label: "STANLEY",
  },
  {
    seat: 6,
    point: { x: 190, y: 780 },
    position: "developer",
    label: "ANGELA",
  },
  {
    seat: 7,
    point: { x: 190, y: 1025 },
    position: "developer",
    label: "KEVIN",
  },
  {
    seat: 10,
    point: { x: 395, y: 915 },
    position: "developer",
    label: "OSCAR",
  },
  {
    seat: 11,
    point: { x: 485, y: 1000 },
    position: "developer",
    label: "MEREDITH",
  },
  {
    seat: 12,
    point: { x: 755, y: 1000 },
    position: "developer",
    label: "CREED",
  },
  { seat: 8, point: { x: 380, y: 260 }, position: "manager", label: "MICHAEL" },
  { seat: 9, point: { x: 190, y: 600 }, position: "accountant", label: "ERIN" },
];
export const desks: (Rect & {
  seat?: number;
  executive?: boolean;
  vertical?: boolean;
})[] = [
  { x: 300, y: 155, w: 160, h: 75, seat: 8, executive: true },
  { x: 735, y: 150, w: 180, h: 80, executive: true },
  { x: 415, y: 495, w: 150, h: 72, seat: 0 },
  { x: 415, y: 575, w: 72, h: 145, seat: 1, vertical: true },
  { x: 495, y: 575, w: 70, h: 145, seat: 2, vertical: true },
  { x: 720, y: 495, w: 150, h: 72, seat: 3 },
  { x: 720, y: 575, w: 72, h: 145, seat: 4, vertical: true },
  { x: 800, y: 575, w: 70, h: 145, seat: 5, vertical: true },
  { x: 120, y: 810, w: 150, h: 65, seat: 6 },
  { x: 120, y: 885, w: 150, h: 65, seat: 7 },
  { x: 280, y: 810, w: 70, h: 140, seat: 10, vertical: true },
  { x: 530, y: 890, w: 75, h: 140, seat: 11, vertical: true },
  { x: 615, y: 890, w: 75, h: 140, seat: 12, vertical: true },
];
export type WorkFacing = "back" | "front" | "left" | "right";
// Match the desk edge nearest each assigned chair. Coordinates are shared by
// the permanent equipment, seated sprite and interaction overlays.
export function workstation(seat: number) {
  if (seat === 9) return { facing: "back" as WorkFacing, keyboard: { x: 154.5, y: 522.5 }, monitor: { x: 151, y: 473 } };
  const desk = desks.find(d => d.seat === seat)!;
  const station = stations.find(s => s.seat === seat)!;
  const facing: WorkFacing = !desk.vertical ? (station.point.y < desk.y ? "front" : "back") : station.point.x < desk.x ? "right" : "left";
  if (facing === "front") return { facing, keyboard: { x: desk.x + desk.w / 2 - 5, y: desk.y - 5 }, monitor: { x: desk.x + desk.w / 2 - 5, y: desk.y + desk.h - 20 } };
  if (facing === "back") return { facing, keyboard: { x: desk.x + desk.w / 2 - 5, y: desk.y + desk.h - 3 }, monitor: { x: desk.x + desk.w / 2 - 5, y: desk.y + 2 } };
  const keyboard = { x: facing === "right" ? desk.x + 8 : desk.x + desk.w - 8, y: desk.y + desk.h / 2 };
  return { facing, keyboard, monitor: { x: keyboard.x + (facing === "right" ? 35 : -35), y: keyboard.y - 18 } };
}
export function workSeat(seat: number): Point {
  const { facing, keyboard } = workstation(seat);
  if (facing === "front") return { x: keyboard.x, y: keyboard.y + 28 };
  return facing === "back" ? { x: keyboard.x, y: keyboard.y + 28 }
    : { x: keyboard.x + (facing === "right" ? -20 : 20), y: keyboard.y + 26 };
}
export const walls: Rect[] = [
  { x: 220, y: 85, w: 12, h: 255 },
  { x: 550, y: 85, w: 12, h: 255 },
  { x: 40, y: 300, w: 55, h: 10 },
  { x: 180, y: 300, w: 40, h: 10 },
  { x: 230, y: 330, w: 220, h: 10 },
  { x: 535, y: 330, w: 25, h: 10 },
  { x: 655, y: 330, w: 425, h: 10 },
  { x: 800, y: 815, w: 150, h: 10 },
  { x: 1040, y: 815, w: 40, h: 10 },
  { x: 800, y: 825, w: 10, h: 255 },
  { x: 40, y: 700, w: 40, h: 10 },
  { x: 80, y: 710, w: 10, h: 370 },
];
export const focusMeetingIsland: Rect = { x: 842, y: 909, w: 194, h: 89 };
export const journalCabinet: Rect = { x: 1025, y: 430, w: 48, h: 120 };
export const furnishings: Rect[] = [
  focusMeetingIsland,
  { x: 100, y: 490, w: 150, h: 45 },
  { x: 250, y: 490, w: 35, h: 175 }, // L reception
  { x: 55, y: 365, w: 44, h: 100 }, // waiting sofa
  { x: 250, y: 95, w: 38, h: 60 },
  { x: 480, y: 95, w: 45, h: 50 }, // cabinets
  { x: 970, y: 140, w: 65, h: 145 }, // owner sofa
  { x: 600, y: 100, w: 90, h: 35 },
  { x: 660, y: 365, w: 240, h: 30 },
  journalCabinet,
  { x: 130, y: 1050, w: 220, h: 28 },
  { x: 450, y: 760, w: 35, h: 35 },
  { x: 100, y: 350, w: 25, h: 25 },
  { x: 1030, y: 1030, w: 30, h: 35 },
  { x: 1030, y: 100, w: 30, h: 35 },
];
const obstacles: Rect[] = [...walls, ...desks, ...furnishings];
export function isWalkable(p: Point, radius = 12): boolean {
  return (
    Number.isFinite(p.x) &&
    Number.isFinite(p.y) &&
    p.x >= 55 + radius &&
    p.x <= 1070 - radius &&
    p.y >= 95 + radius &&
    p.y <= 1070 - radius &&
    !(p.x < 100 && p.y > 700) &&
    !obstacles.some(
      (r) =>
        p.x > r.x - radius &&
        p.x < r.x + r.w + radius &&
        p.y > r.y - radius &&
        p.y < r.y + r.h + radius,
    )
  );
}
function clearLine(a: Point, b: Point): boolean {
  if (!isWalkable(a) || !isWalkable(b)) return false;
  // Continuous segment/AABB intersections prevent even sub-pixel corner cuts.
  const blocked = obstacles.map((r) => ({
    x: r.x - 12 + 1e-7,
    y: r.y - 12 + 1e-7,
    w: r.w + 24 - 2e-7,
    h: r.h + 24 - 2e-7,
  }));
  blocked.push({ x: 0, y: 700 + 1e-7, w: 100 - 1e-7, h: 420 });
  return !blocked.some((r) => {
    let enter = 0,
      leave = 1;
    for (const [origin, delta, low, high] of [
      [a.x, b.x - a.x, r.x, r.x + r.w],
      [a.y, b.y - a.y, r.y, r.y + r.h],
    ]) {
      if (Math.abs(delta) < 1e-10) {
        if (origin < low || origin > high) return false;
      } else {
        const t1 = (low - origin) / delta,
          t2 = (high - origin) / delta;
        enter = Math.max(enter, Math.min(t1, t2));
        leave = Math.min(leave, Math.max(t1, t2));
        if (enter > leave) return false;
      }
    }
    return true;
  });
}
/** A* on the floor, with no diagonal corner-cutting and safe line-of-sight smoothing. */
export function findPath(start: Point, target: Point): Point[] {
  if (!isWalkable(start) || !isWalkable(target)) return [];
  if (clearLine(start, target)) return [target];
  const step = 10,
    key = (p: Point) => `${p.x},${p.y}`;
  const nearest = (p: Point) => {
    const options: Point[] = [];
    for (let dx = -2; dx <= 2; dx++)
      for (let dy = -2; dy <= 2; dy++) {
        const q = {
          x: Math.round(p.x / step) * step + dx * step,
          y: Math.round(p.y / step) * step + dy * step,
        };
        if (isWalkable(q) && clearLine(p, q)) options.push(q);
      }
    return options.sort(
      (a, b) =>
        Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y),
    )[0];
  };
  const first = nearest(start),
    last = nearest(target);
  if (!first || !last) return [];
  const open = [first],
    costs = new Map([[key(first), 0]]),
    parent = new Map<string, Point>(),
    closed = new Set<string>();
  const heuristic = (p: Point) => Math.hypot(p.x - last.x, p.y - last.y);
  while (open.length) {
    open.sort(
      (a, b) =>
        costs.get(key(b))! + heuristic(b) - (costs.get(key(a))! + heuristic(a)),
    );
    const p = open.pop()!,
      pk = key(p);
    if (closed.has(pk)) continue;
    if (pk === key(last)) {
      const route: Point[] = [target, p];
      let current = p;
      while (parent.has(key(current))) {
        current = parent.get(key(current))!;
        route.push(current);
      }
      route.reverse();
      const smooth: Point[] = [];
      let anchor = start;
      for (let i = 0; i < route.length;) {
        let j = route.length - 1;
        while (j > i && !clearLine(anchor, route[j])) j--;
        smooth.push(route[j]);
        anchor = route[j];
        i = j + 1;
      }
      return smooth;
    }
    closed.add(pk);
    for (const [dx, dy] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ]) {
      const q = { x: p.x + dx * step, y: p.y + dy * step },
        qk = key(q);
      if (closed.has(qk) || !isWalkable(q) || !clearLine(p, q)) continue;
      const cost = costs.get(pk)! + step * Math.hypot(dx, dy);
      if (cost < (costs.get(qk) ?? Infinity)) {
        costs.set(qk, cost);
        parent.set(qk, p);
        open.push(q);
      }
    }
  }
  return [];
}
