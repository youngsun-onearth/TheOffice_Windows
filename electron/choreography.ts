import { findPath, isWalkable, stations, type Point } from "./layout";
export type Journey = {
  kind: "arrival" | "departure" | "vacation-departure" | "report" | "return" | "share" | "share-return" | "user-visit" | "user-return";
  recipientName?: string;
  questionId?:string;
  purpose?: 'question' | 'report';
  startedAt: number;
  walkStartsAt: number;
  walkEndsAt: number;
  endsAt: number;
  route: Point[];
};
export const entryPoint: Point = { x: 85, y: 190 };
export const WALK_SPEED = 195;
export function routeLength(route: Point[]) {
  return route
    .slice(1)
    .reduce(
      (sum, p, i) => sum + Math.hypot(p.x - route[i].x, p.y - route[i].y),
      0,
    );
}
export function createJourney(
  kind: "arrival" | "departure" | "vacation-departure",
  seat: number,
  startedAt = Date.now(),
): Journey {
  const station = stations.find((s) => s.seat === seat);
  if (!station) throw new Error("이동할 자리를 찾을 수 없습니다.");
  const start = kind === "arrival" ? entryPoint : station.point;
  const end = kind === "arrival" ? station.point : entryPoint;
  const path = findPath(start, end);
  if (!path.length) throw new Error("출입문까지 이동 경로를 찾을 수 없습니다.");
  const route = [start, ...path];
  const walkStartsAt = startedAt + (kind === "arrival" ? 1100 : kind === "departure" ? 1900 : 0);
  const walkEndsAt = walkStartsAt + (routeLength(route) / WALK_SPEED) * 1000;
  return {
    kind,
    route,
    startedAt,
    walkStartsAt,
    walkEndsAt,
    endsAt: walkEndsAt + (kind === "arrival" ? 1200 : 450),
  };
}
export function createReportJourney(seat:number, managerSeat:number, back=false, startedAt=Date.now()):Journey {
  const worker=stations.find(s=>s.seat===seat)!, manager=stations.find(s=>s.seat===managerSeat)!;
  const reportingPoint={x:manager.point.x+60,y:manager.point.y+15};
  const start=back?reportingPoint:worker.point,end=back?worker.point:reportingPoint;
  const route=[start,...findPath(start,end)];
  if(route.length<2)throw new Error('팀장실 보고 이동 경로를 찾을 수 없습니다.');
  const walkStartsAt=startedAt+150,walkEndsAt=walkStartsAt+routeLength(route)/WALK_SPEED*1000;
  return {kind:back?'return':'report',startedAt,walkStartsAt,walkEndsAt,endsAt:walkEndsAt+350,route};
}
export function createUserJourney(seat:number,owner:Point,back=false,startedAt=Date.now(),visited?:Point):Journey {
 const worker=stations.find(s=>s.seat===seat);if(!worker)throw new Error('팀원 자리를 찾을 수 없습니다.');
 const targets=visited?[visited]:[{x:owner.x-65,y:owner.y+45},{x:owner.x+65,y:owner.y+45},{x:owner.x,y:owner.y+65},{x:owner.x,y:owner.y-65},owner];
 for(const target of targets){
  if(!isWalkable(target))continue;
  const start=back?target:worker.point,end=back?worker.point:target,path=findPath(start,end);
  if(!path.length)continue;
  const route=[start,...path],walkStartsAt=startedAt+150,walkEndsAt=walkStartsAt+routeLength(route)/WALK_SPEED*1000;
  return {kind:back?'user-return':'user-visit',startedAt,walkStartsAt,walkEndsAt,endsAt:walkEndsAt+200,route};
 }
 throw new Error('대표에게 이동할 경로를 찾을 수 없습니다.');
}
export function createSharingJourney(seat:number,targetSeat:number,back=false,startedAt=Date.now()):Journey {
  const source=stations.find(s=>s.seat===seat),target=stations.find(s=>s.seat===targetSeat);
  if(!source||!target||seat===targetSeat)throw new Error('완료 내용을 공유할 서로 다른 팀원이 필요합니다.');
  const candidates=[{x:target.point.x-75,y:target.point.y+75},{x:target.point.x+75,y:target.point.y+75},{x:target.point.x-75,y:target.point.y-75},{x:target.point.x+75,y:target.point.y-75},{x:target.point.x-55,y:target.point.y},{x:target.point.x+55,y:target.point.y},{x:target.point.x,y:target.point.y+55},{x:target.point.x,y:target.point.y-55}];
  for(const point of candidates){
    if(!isWalkable(point))continue;
    const start=back?point:source.point,end=back?source.point:point;
    const path=findPath(start,end);if(!path.length)continue;
    const route=[start,...path],walkStartsAt=startedAt+150,walkEndsAt=walkStartsAt+routeLength(route)/WALK_SPEED*1000;
    return {kind:back?'share-return':'share',startedAt,walkStartsAt,walkEndsAt,endsAt:walkEndsAt+(back?200:1000),route};
  }
  throw new Error('다음 업무 담당자에게 완료 공유하러 갈 경로를 찾을 수 없습니다.');
}
export function journeyPose(journey: Journey, now: number) {
  const { route, walkStartsAt, walkEndsAt, endsAt, kind } = journey;
  const leaving = kind === "departure" || kind === "vacation-departure";
  let remaining = Math.max(0, ((now - walkStartsAt) / 1000) * WALK_SPEED),
    point = route[0],
    direction = 1;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1],
      b = route[i],
      length = Math.hypot(b.x - a.x, b.y - a.y);
    direction = b.x < a.x ? -1 : 1;
    if (remaining < length) {
      point = {
        x: a.x + ((b.x - a.x) * remaining) / length,
        y: a.y + ((b.y - a.y) * remaining) / length,
      };
      break;
    }
    remaining -= length;
    point = b;
  }
  const phase =
    now < walkStartsAt
      ? kind === "departure"
        ? "packing"
        : "greeting"
      : now < walkEndsAt
        ? "walking"
        : leaving
          ? "exiting"
          : now < endsAt
            ? "greeting"
            : "settled";
  const opacity =
    phase === "exiting"
      ? Math.max(0, 1 - (now - walkEndsAt) / (endsAt - walkEndsAt))
      : kind === "arrival"
        ? Math.min(1, Math.max(0, (now - journey.startedAt) / 250))
        : 1;
  return {
    point,
    direction,
    phase,
    opacity,
    walking: phase === "walking",
    waving: phase === "greeting",
    packing: phase === "packing",
    carrying: kind === "departure",
    done: now >= endsAt,
  };
}
