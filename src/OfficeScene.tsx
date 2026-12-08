import {attendeePose,meetingOwner,type Meeting} from '../electron/meetings';
import {MeetingButton,MeetingPerson,useMeetingClock} from './MeetingScene';
import {VENTURE_NAME} from '../electron/venture-types';
import { FocusRoom, OfficeSurfaces, StudioMaterials, StudioSofa as Sofa } from './StudioInterior';
import {
  memo,
  useEffect,
  useMemo,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  Plane,
  UserRoundX,
  Plus,
  StickyNote,
  Crown,
  MousePointer2,
  Shirt,
  Navigation,
  Check,
  AlertTriangle,
  Lightbulb,
} from "lucide-react";
import { workHealth, workElapsed } from "../electron/progress";
import { pendingWorkResult } from "../electron/work-results";
import {deskBlocks,deskBlockNames,type DeskBlockId} from '../electron/desk-blocks';
import { useWorkClock } from "./WorkProgress";
import { api, type Member, type Position, type Department } from "./api";
import { PixelPerson, PERSON_WIDTH, PERSON_HEIGHT } from "./Characters";
export {Window as RoomWindow,Plant as RoomPlant,Sofa as RoomSofa,Chair as RoomChair,Desk as RoomDesk,Cabinet as RoomCabinet};
import {
  createJourney,
  entryPoint,
  journeyPose,
} from "../electron/choreography";
import {
  WORLD,
  workSeat,
  workstation,
  ownerHome,
  stations,
  desks,
  walls,
  focusMeetingIsland,
  journalCabinet,
  findPath,
  isWalkable,
  type Point,
  type Rect,
} from "../electron/layout";
export { Avatar } from "./Characters";
export const officeSeats = stations
  .filter((s) => s.position === "developer")
  .map((s) => s.point);
const ideaCabinet = { ...journalCabinet, y: journalCabinet.y + journalCabinet.h + 66, h: 64 };
const cabinetStyle = ({ x, y, w, h }: Rect) => ({
  left: `${x / WORLD * 100}%`, top: `${y / WORLD * 100}%`,
  width: `${w / WORLD * 100}%`, height: `${h / WORLD * 100}%`,
});
export const statusLabels: Record<Member["status"], string> = {
  idle: "지시 대기",
  working: "업무 중",
  handoff: "인수인계 작성",
  onboarding: "인수인계 확인",
  approval: "승인 대기",
  question: "대표 답변 대기",
  retiring: "퇴장 중",
  vacation: "휴가 이동 중",
  error: "확인 필요",
};
function Label({
  x,
  y,
  children,
  sub,
}: {
  x: number;
  y: number;
  children: ReactNode;
  sub?: string;
}) {
  return (
    <g className="map-label">
      <text x={x} y={y} textAnchor="middle">
        {children}
      </text>
      {sub && (
        <text x={x} y={y + 15} textAnchor="middle" className="map-label-sub">
          {sub}
        </text>
      )}
    </g>
  );
}
function Window({ x, w = 150 }: { x: number; w?: number }) {
  return <g transform={`translate(${x} 45)`}>
    <rect x="-3" y="-3" width={w+6} height="38" fill="#4c6068"/>
    <rect width={w} height="32" fill="#c8e3e8"/>
    <path d={`M0 26Q${w*.35} 22 ${w} 29v3H0Z`} fill="#a3bec7"/>
    <path d={`M${w*.15} 0h14l-18 32H${w*.15-18}zM${w*.74} 0h5l-17 32h-5z`} fill="#eefafa" opacity=".8"/>
    <path d={`M${w*.54} 0v32`} stroke="#71858b" strokeWidth="2"/>
    <path d={`M-5 35h${w+10}`} stroke="#f7fcfc" strokeWidth="5"/>
  </g>;
}
function Plant({x,y}: {x:number;y:number}) {
  return <g transform={`translate(${x} ${y})`} shapeRendering="geometricPrecision">
    <ellipse cx="3" cy="7" rx="17" ry="5" fill="#283a4330"/>
    <path d="M-13-16h26l-3 23h-20z" fill="#adbfc3"/>
    <path d="M-9-15h5l1 20h-5z" fill="#e4eff1"/>
    <ellipse cy="-16" rx="13" ry="4" fill="#526660"/>
    {[-54,-28,4,34,56].map((angle,i)=><g key={angle} transform={`translate(0 -16) rotate(${angle})`}>
      <path d="M0 0q5-22 0-45" stroke="#355f50" strokeWidth="2" fill="none"/>
      <path d="M1-11q-17-11-6-38Q8-39 1-11Z" fill={i%2?'#327c63':'#4d9777'}/>
      <path d="M1-14q-3-13-5-30" stroke="#90b995" fill="none"/>
    </g>)}
  </g>;
}
function Cabinet({
  x,
  y,
  w = 65,
  h = 48,
}: {
  x: number;
  y: number;
  w?: number;
  h?: number;
}) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x="4" y="8" width={w} height={h} fill="#2b3e3e26" />
      <rect width={w} height={h} fill="#57676f" />
      <rect y="-8" width={w} height="8" fill="#e5ecee" />
      {[0, 1, 2].map((i) => (
        <g key={i}>
          <rect
            x="3"
            y={(i * h) / 3 + 2}
            width={w - 6}
            height={h / 3 - 3}
            fill="#aabbbf"
          />
          <rect
            x={w / 2 - 9}
            y={(i * h) / 3 + 6}
            width="18"
            height="4"
            fill="#eef5f6"
          />
          <path
            d={`M${w / 2 - 6} ${(i * h) / 3 + 11}h12`}
            stroke="#384a51"
            strokeWidth="2"
          />
        </g>
      ))}
    </g>
  );
}
function Chair({ x, y }: { x: number; y: number }) {
  return <g transform={`translate(${x} ${y})`} shapeRendering="geometricPrecision">
    <ellipse cy="9" rx="22" ry="6" fill="#28353930"/>
    <path d="M0-6v14m0-2-17 4m17-4 16 4m-16-4-8 8" stroke="#8b9ca4" strokeWidth="3" fill="none"/>
    <rect x="-16" y="-15" width="33" height="15" rx="5" fill="#232d34"/>
    <rect x="-15" y="-30" width="31" height="21" rx="5" fill="#37424a"/>
    <path d="M-12-25h25m-25 4h25m-25 4h25" stroke="#64737b"/>
    <path d="M-20-14v8q0 4 5 4m35-12v8q0 4-5 4" stroke="#c2cfd3" strokeWidth="3" fill="none"/>
  </g>;
}
function Desk({
  desk,
  occupied,
  id,
}: {
  desk: (typeof desks)[number];
  occupied: boolean;
  id: string;
}) {
  const { x, y, w, h, executive, vertical } = desk;
  const glassTop = desk.seat === 3 || desk.seat === 4 || desk.seat === 5;
  const topMaterial = executive ? 'walnut' : glassTop ? 'glass' : 'wood';
  const mx = vertical ? w / 2 - 19 : w / 2 - 26,
    my = vertical ? 25 : 6;
  const work = desk.seat === undefined ? { facing: "back", monitor: { x: x + mx + 21, y: y + my }, keyboard: { x: x + mx + 21, y: y + h - 3 } } : workstation(desk.seat);
  return (
    <g data-desk-seat={desk.seat} transform={`translate(${x} ${y})`}>
      <rect x="5" y="13" width={w} height={h+6} rx="5" fill="#27343b23"/>
      <path d={`M8 ${h-3}v21h10m${w-38} 0h11v-21`} fill="none" stroke="#52636a" strokeWidth="5"/>
      <rect y="-9" width={w} height={h+14} rx="5" fill={executive?'#543331':'#83969f'}/>
      <rect y="-13" width={w} height={h+13} rx="5" fill={`url(#${id}-${topMaterial})`}/>
      <path d={`M5-12h${w-10}`} stroke={executive?'#ab796a':'#f6fcff'} strokeWidth="2"/>
      {glassTop && <g fill="none" stroke="#729e9b" opacity=".52">
        <rect x="4" y="-10" width={w-8} height={h+6} rx="4" stroke="#f4ffff" strokeWidth="2"/>
      </g>}
      <g className="desk-equipment" data-facing={work.facing}>
      {(work.facing === "back" || work.facing === "front") ? (
      <g transform={`translate(${work.monitor.x - x - 21} ${work.monitor.y - y})`}>
        <rect x="-2" y="-23" width="48" height="31" fill="#293e49" />
        <rect
          x="1"
          y="-20"
          width="42"
          height="24"
          fill={occupied ? "#284b58" : "#647e83"}
        />
        {occupied && work.facing !== "front" && (
          <>
            <path
              d="M5-16h15M5-12h29M9-8h15M9-4h25M5 0h16"
              stroke="#9bbeb2"
              strokeWidth="2"
            />
            <rect x="33" y="-16" width="4" height="4" fill="#c4b276" />
          </>
        )}
        <rect x="17" y="8" width="8" height="7" fill="#51636b" />
        <rect x="8" y="14" width="28" height="3" fill="#6c8082" />
        <rect x="47" y="25" width="6" height="8" rx="2" fill="#d8d8c9" />
      </g>
      ) : <g transform={`translate(${work.monitor.x - x} ${work.monitor.y - y})`}>
        <path d="M-5-20h10v39H-5Z" fill="#2a404b" />
        <path d={work.facing === "right" ? "M-5-17h5v31h-5Z" : "M0-17h5v31H0Z"} fill={occupied ? "#427a84" : "#647e83"} />
        <path d="M0 19v8m-10 0h20" stroke="#536c75" strokeWidth="3" />
      </g>}
      <g className="desk-keyboard" transform={`translate(${work.keyboard.x - x} ${work.keyboard.y - y})`}>
        {(work.facing === "back" || work.facing === "front") ? <><rect x="-21" y="-5" width="42" height="10" fill="#d7d9cd" /><path d="M-18-2h35M-17 1h30" stroke="#8e9c98" /></>
          : <><rect x="-7" y="-15" width="14" height="30" fill="#d7d9cd" /><path d="M-4-12v24M0-12v24M4-12v24" stroke="#8e9c98" /></>}
      </g>
      </g>
      <g transform={`translate(12 ${h-28}) rotate(-5)`}>
        <rect x="1" y="2" width="19" height="22" fill="#52667055"/>
        <rect width="19" height="22" fill="#f8f7f4"/>
        <path d="M3 3h13v11H3Z" fill={vertical?'#246e62':'#c36049'}/>
        <path d="M3 18h9" stroke="#252d32" strokeWidth="2"/>
      </g>
    </g>
  );
}
function GlassWall({ r }: { r: Rect }) {
  const horizontal = r.w > r.h;
  return (
    <g>
      <rect
        x={r.x + 4}
        y={r.y + 5}
        width={r.w}
        height={r.h + 7}
        fill="#344c4022"
      />
      {horizontal ? (
        <>
          <rect x={r.x} y={r.y - 43} width={r.w} height="43" fill="#b7e0ea48" />
          <path
            d={`M${r.x} ${r.y}v-46h${r.w}v46`}
            fill="none"
            stroke="#5d716f"
            strokeWidth="4"
          />
          <path d={`M${r.x+2} ${r.y-42}h${r.w-4}`} stroke="#f2fbff" strokeWidth="2"/>
          {Array.from({ length: Math.floor(r.w / 70) }, (_, i) => (
            <path
              key={i}
              d={`M${r.x + (i + 1) * 70} ${r.y - 44}v44`}
              stroke="#71817a"
              strokeWidth="3"
            />
          ))}
          <rect x={r.x} y={r.y} width={r.w} height="6" fill="#7e9198" />
        </>
      ) : (
        <>
          <rect
            x={r.x}
            y={r.y - 40}
            width={r.w}
            height={r.h + 40}
            fill="#adc0c7"
          />
          <rect
            x={r.x}
            y={r.y - 40}
            width="4"
            height={r.h + 40}
            fill="#eaf5f6"
          />
          <rect
            x={r.x + r.w - 3}
            y={r.y - 40}
            width="3"
            height={r.h + 40}
            fill="#657881"
          />
        </>
      )}
    </g>
  );
}
type SceneLayer = { y: number; key: string; node: ReactNode };

function roomFurniture(id: string, hasDepartment: boolean, occupied: ReadonlySet<number>, hasJourneys: boolean) {
  const layers: SceneLayer[] = [];
  desks.forEach((desk, i) =>
    layers.push({
      y: desk.y + desk.h,
      key: `desk${i}`,
      node: (
        <Desk
          desk={desk}
          occupied={
            desk.seat === undefined
              ? hasDepartment
              : occupied.has(desk.seat)
          }
          id={id}
        />
      ),
    }),
  );
  layers.push({
    key: 'focus-meeting-seats',
    y: focusMeetingIsland.y + focusMeetingIsland.h,
    node: <FocusRoom {...focusMeetingIsland}/>,
  });
  walls.forEach((r, i) =>
    layers.push({ y: r.y + r.h, key: `wall${i}`, node: <GlassWall r={r} /> }),
  );
  layers.push({
    y: 545,
    key: "reception",
    node: (
      <g>
        <rect x="105" y="510" width="155" height="35" fill="#47645d" />
        <rect
          x="100"
          y="480"
          width="160"
          height="45"
          fill={`url(#${id}-wood)`}
        />
        <rect x="250" y="480" width="35" height="185" fill="#448471" />
        <rect
          x="250"
          y="478"
          width="35"
          height="170"
          fill={`url(#${id}-wood)`}
        />
        <path
          d="M103 483h177v163"
          stroke="#e3f2ef"
          strokeWidth="3"
          fill="none"
        />
        <rect x="130" y="457" width="43" height="31" fill="#344d58" />
        <rect x="134" y="461" width="35" height="23" fill="#739598" />
        <rect x="150" y="488" width="7" height="12" fill="#5c7276" />
        <rect x="137" y="518" width="35" height="9" fill="#d2d6c3" />
        <rect x="205" y="490" width="25" height="18" fill="#e9dfbc" />
        <path
          d="M208 493h19m-19 5h17m-17 5h15"
          stroke="#b5ac87"
          strokeWidth="1"
        />
        <rect x="107" y="525" width="133" height="21" fill="#254452" />
        <text x="173" y="540" textAnchor="middle" className="reception-sign">
          DUNDER MIFFLIN
        </text>
      </g>
    ),
  });
  [
    { x: 65, y: 365, w: 34, h: 100 },
    { x: 970, y: 140, w: 65, h: 145 },
  ].forEach((p, i) =>
    layers.push({ y: p.y + p.h, key: `sofa${i}`, node: <Sofa {...p} /> }),
  );
  [
    { x: 250, y: 100, w: 38, h: 55 },
    { x: 480, y: 100, w: 45, h: 45 },
    { x: 600, y: 105, w: 90, h: 30 },
    { x: 660, y: 370, w: 240, h: 25 },
    journalCabinet,
    { x: 130, y: 1050, w: 220, h: 28 },
  ].forEach((p, i) =>
    layers.push({ y: p.y + p.h, key: `cab${i}`, node: <Cabinet {...p} /> }),
  );
  layers.push({
    key: 'gallery-console', y: 396,
    node: <g transform="translate(674 369)" shapeRendering="geometricPrecision">
      <rect y="-8" width="70" height="7" rx="2" fill="#e6edee"/>
      <path d="M10-10c-3-20 7-34 22-34s27 15 23 34h-9c3-15-4-25-14-25s-17 11-13 25Z" fill="#d64d39"/>
      <rect x="88" y="-31" width="32" height="29" fill="#303a43"/>
      <rect x="90" y="-29" width="28" height="24" fill="#f3f1ed"/>
      <path d="M92-8l13-18 10 18z" fill="#376d63"/>
      <path d="M140-5h30m-28-3h25m-24-3h28" stroke="#535370" strokeWidth="2"/>
    </g>,
  });
  [
    { x: 115, y: 370 },
    { x: 1045, y: 125 },
    { x: 1045, y: 1050 },
    { x: 470, y: 785 },
  ].forEach((p, i) =>
    layers.push({ y: p.y, key: `plant${i}`, node: <Plant {...p} /> }),
  );
  layers.push({
    y: 191,
    key: "entry-door",
    node: (
      <g className={hasJourneys ? "entry-door open" : "entry-door"}>
        <rect x="36" y="105" width="24" height="99" fill="#c1cdd0" />
        <rect x="40" y="109" width="18" height="91" fill="#2c454b" />
        <path
          d="M58 111l29 13v78l-29-4Z"
          fill="#507c78"
          stroke="#344c50"
          strokeWidth="2"
        />
        <path d="M63 123l17 7v31l-17-4Z" fill="#bedbe0" />
        <rect x="77" y="172" width="4" height="7" fill="#e5f2f5" />
        <text x="85" y="97" textAnchor="middle" className="map-label-sub">
          IN / OUT
        </text>
      </g>
    ),
  });
  return layers;
}

const RoomSurfaces = memo(function RoomSurfaces({ id }: { id: string }) {
  return <>
    <StudioMaterials id={id}/>
    <OfficeSurfaces id={id}/>
    {[{x:70,w:110},{x:290,w:185},{x:600,w:180},{x:835,w:190}].map(window=><Window key={window.x} {...window}/>)}
    <Label x={132} y={205} sub="SCRANTON · 2F">
      입구
    </Label>
    <Label x={385} y={115} sub="MICHAEL’S OFFICE">
      팀장실
    </Label>
    <Label x={805} y={115} sub="FORMER CONFERENCE ROOM">
      대표실
    </Label>
    <Label x={165} y={440} sub="ERIN’S DESK">
      리셉션 · 경리
    </Label>
    <Label x={944} y={1027} sub="MEETING ROOM">
      포커스 룸
    </Label>
    <g opacity=".6" stroke="#f2fcff" fill="none" strokeWidth="2">
      <path d="M95 300v-80q85 0 85 80M450 330v-80q85 0 85 80M655 330v-80q-85 0-85 80M950 815v-80q90 0 90 80" />
    </g>
    <rect x="100" y="635" width="130" height="37" fill="#286a5d" />
    <text x="165" y="659" textAnchor="middle" className="welcome-mat">
      WELCOME
    </text>
  </>;
});

export default function OfficeScene({
  members,
  meeting,
  onMeeting,
  onVenture,
  onVentureCabinet,
  selected,
  onSelect,
  onReadResults,
  onHire,
  onVacation,
  onDismiss,
  departmentName,
  department,
  onOwner,
  ownerQuestions = 0,
  onQuestions,
  onErinNote,
  onTodo,
  onJournal,
  onTeamJournal,
  onGuidelines,
  onAccountantGuidelines,
  onCustomize,
  onDeskBlocks,
  zoom,
}: {
  members: Member[];
  meeting?:Meeting;
  onMeeting:(origin:Point,origins:ReadonlyMap<string,Point>)=>void;
  onVenture?:()=>void;
  onVentureCabinet?:()=>void;
  selected?: string;
  onSelect: (id: string) => void;
  onReadResults: (id: string, resultIds: string[]) => void;
  onHire: (position?: Position, seat?: number) => void;
  onVacation: (id: string) => void;
  onDismiss: (id: string) => void;
  departmentName: string;
  department?: Department;
  onOwner: () => void;
  ownerQuestions?:number;
  onQuestions?:()=>void;
  onErinNote: () => void;
  onTodo: () => void;
  onJournal: () => void;
  onTeamJournal: () => void;
  onGuidelines: () => void;
  onAccountantGuidelines: () => void;
  onCustomize: () => void;
  onDeskBlocks:(blockId?:DeskBlockId)=>void;
  zoom: number;
}) {
  const workNow = useWorkClock(members.some(member => member.progress));
  const id = useId().replace(/:/g, ""),
    svgRef = useRef<SVGSVGElement>(null);
  const [compactBlocks,setCompactBlocks]=useState(false);
  useEffect(()=>{
    const scene=svgRef.current?.parentElement;if(!scene)return;
    const observer=new ResizeObserver(()=>setCompactBlocks(scene.clientWidth<480));
    observer.observe(scene);return()=>observer.disconnect();
  },[]);
  const focusMeeting=meeting?.venue==='focus'&&meeting.departmentId===department?.id?meeting:undefined;
  const clock=useMeetingClock(focusMeeting);
  const away=new Set(meeting?.attendees.map(person=>person.id));
  const [player, setPlayer] = useState<Point>(() =>
    meeting ? focusMeeting?.attendees[0].route[0] || department?.owner.location || ownerHome : department ? entryPoint : ownerHome,
  );
  const playerRef = useRef(player),
    routeRef = useRef<Point[]>([]),
    frameRef = useRef(0),
    lastFrame = useRef(0);
  const [moving, setMoving] = useState(false),
    [target, setTarget] = useState<Point>(),
    [entering, setEntering] = useState(!!department&&!meeting),
    [notice, setNotice] = useState("빈 바닥을 클릭하면 대표가 이동합니다");
  const [journeyClock, setJourneyClock] = useState(Date.now);
  const [facing, setFacing] = useState(1);
  const [companionEntry] = useState(() =>
    createJourney("arrival", 9, Date.now() + 350),
  );
  useEffect(()=>{
    if(!meeting?.ventureId)return;
    cancelAnimationFrame(frameRef.current);
    routeRef.current=[];
    setMoving(false);setTarget(undefined);setEntering(false);
    if(focusMeeting){
      playerRef.current=focusMeeting.attendees[0].route[0];
      setPlayer(playerRef.current);
    }
  },[meeting?.ventureId]);
  const companionEntering = journeyClock < companionEntry.endsAt;
  const hasJourneys =
    members.some((m) => !!m.journey && journeyClock < m.journey.endsAt) ||
    (members.some((m) => m.companion || m.position === "accountant") && companionEntering);
  useEffect(() => {
    if (!hasJourneys) return;
    let frame = 0;
    const tick = () => {
      setJourneyClock(Date.now());
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [hasJourneys]);
  const poses = new Map(
    members
      .filter((m) => m.journey)
      .map((m) => [
        m.id,
        journeyPose(m.journey!, Math.max(journeyClock, m.journey!.startedAt)),
      ]),
  );
  for (const m of members) {
    if (
      (m.companion || m.position === "accountant") &&
      companionEntering &&
      !m.journey &&
      !["retiring", "vacation", "onboarding"].includes(m.status)
    )
      poses.set(m.id, journeyPose(companionEntry, journeyClock));
  }
  const save = (p: Point) => {
    if (department)
      void api
        .setOwnerLocation(department.id, p)
        .catch((e) => setNotice(`위치 저장 실패: ${e.message}`));
  };
  useEffect(
    () => () => {
      cancelAnimationFrame(frameRef.current);
      if (department && routeRef.current.length)
        void api
          .setOwnerLocation(department.id, playerRef.current)
          .catch(() => {});
    },
    [department?.id],
  );
  const advance = (now: number) => {
    const dt = Math.min((now - (lastFrame.current || now)) / 1000, 0.05);
    lastFrame.current = now;
    let distance = dt * 200,
      p = { ...playerRef.current };
    while (distance > 0 && routeRef.current.length) {
      const next = routeRef.current[0],
        dx = next.x - p.x,
        dy = next.y - p.y,
        d = Math.hypot(dx, dy);
      if (d <= distance) {
        p = next;
        routeRef.current.shift();
        distance -= d;
      } else {
        p = { x: p.x + (dx / d) * distance, y: p.y + (dy / d) * distance };
        distance = 0;
      }
    }
    if (Math.abs(p.x - playerRef.current.x) > 0.01)
      setFacing(p.x < playerRef.current.x ? -1 : 1);
    playerRef.current = p;
    setPlayer(p);
    if (routeRef.current.length)
      frameRef.current = requestAnimationFrame(advance);
    else {
      setMoving(false);
      setTarget(undefined);
      setNotice("빈 바닥을 클릭하면 대표가 이동합니다");
      save(p);
    }
  };
  const move = (point: Point) => {
    const route = findPath(playerRef.current, point);
    if (!route.length) {
      setNotice("책상이나 벽 대신 빈 바닥을 선택해 주세요");
      return;
    }
    cancelAnimationFrame(frameRef.current);
    routeRef.current = route;
    lastFrame.current = 0;
    setTarget(point);
    setMoving(true);
    setNotice("이동 중 · 다른 바닥을 클릭하면 목적지를 바꿉니다");
    frameRef.current = requestAnimationFrame(advance);
  };
  useEffect(()=>{
    if(department)void api.enterDepartment(department.id).catch(e=>setNotice(e.message));
  },[department?.id]);
  const enteredDepartment=useRef(!!meeting);
  useEffect(() => {
    if (!department || enteredDepartment.current) return;
    if(meeting){enteredDepartment.current=true;return;}
    const timer = setTimeout(() => {
      enteredDepartment.current=true;
      move(ownerHome);
      setEntering(false);
    }, 900);
    return () => clearTimeout(timer);
  }, [department?.id, !!meeting]);
  const clickFloor = (e: MouseEvent<SVGSVGElement>) => {
    if (!department || entering || meeting) return;
    const svg = svgRef.current,
      matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return;
    const screen = svg.createSVGPoint();
    screen.x = e.clientX;
    screen.y = e.clientY;
    const p = screen.matrixTransform(matrix.inverse());
    move({ x: Math.round(p.x), y: Math.round(p.y) });
  };
  const occupiedSeats = members.map(member => member.seat).sort((a, b) => a - b).join(',');
  const hasDepartment = !!department;
  const furniture = useMemo(
    () => roomFurniture(id, hasDepartment, new Set(occupiedSeats.split(',').filter(Boolean).map(Number)), hasJourneys),
    [id, hasDepartment, occupiedSeats, hasJourneys],
  );
  const layers = [...furniture];
  stations.forEach(({ point: seatPoint, seat }) => {
    const m = members.find((m) => m.seat === seat);
    const seated = !!m && !poses.has(m.id) && ["working", "handoff", "onboarding"].includes(m.status);
    if (!seated) layers.push({
      y: seatPoint.y - 1,
      key: `chair${seat}`,
      node: <Chair x={seatPoint.x} y={seatPoint.y - 6} />,
    });
    if (!m || away.has(m.id)) return;
    const pose = poses.get(m.id),
      point = pose?.point || (seated ? workSeat(seat) : seatPoint);
    const health = workHealth(m, workNow);
    layers.push({
      y: seated ? Math.max(point.y, (desks.find(d => d.seat === seat)?.y ?? 480) + (desks.find(d => d.seat === seat)?.h ?? 65) + 1) : point.y,
      key: m.id,
      node: (
        <g
          opacity={pose?.opacity ?? 1}
          data-member-id={m.id}
          data-phase={
            pose?.phase ||
            (health.level !== "normal" ? "waiting-progress" : undefined) ||
            (["working", "handoff", "onboarding"].includes(m.status)
              ? "working-seated"
              : "standing")
          }
          data-x={point.x.toFixed(1)}
          data-y={point.y.toFixed(1)}
        >
          <ellipse cx={point.x} cy={point.y} rx="25" ry="7" fill="#20333c38" />
          {selected === m.id && (
            <ellipse
              cx={point.x}
              cy={point.y}
              rx="29"
              ry="10"
              fill="none"
              stroke="#f28c6f"
              strokeWidth="2"
              className="selection-ring"
            />
          )}
          <g
            transform={`translate(${point.x - PERSON_WIDTH / 2} ${point.y - PERSON_HEIGHT})`}
          >
            <PixelPerson
              color={m.color}
              appearance={m.appearance}
              facing={workstation(seat).facing}
              seated={
                !pose && ["working", "handoff", "onboarding"].includes(m.status)
              }
              working={
                ["working", "handoff", "onboarding"].includes(m.status) &&
                !pose &&
                health.level === "normal"
              }
              waiting={!pose && health.level !== "normal"}
              walking={pose?.walking}
              waving={pose?.waving}
              packing={pose?.packing}
              carrying={pose?.carrying}
              direction={pose?.walking ? pose.direction : 1}
            />
          </g>
        </g>
      ),
    });
  });
  if(focusMeeting)for(const person of focusMeeting.attendees){
    const pose=attendeePose(person,focusMeeting,clock);
    layers.push({key:'meeting-'+person.id,y:pose.settled?Math.max(999,pose.point.y)+pose.point.y/10000:pose.point.y,
      node:<MeetingPerson person={person} pose={pose} company={false} onSelect={person.id===meetingOwner?onOwner:()=>onSelect(person.id)}/>});
  }
  if (department && !meeting)
    layers.push({
      y: player.y,
      key: "player",
      node: (
        <g
          data-testid="player-sprite"
          data-x={player.x.toFixed(1)}
          data-y={player.y.toFixed(1)}
          data-moving={moving}
        >
          <ellipse
            cx={player.x}
            cy={player.y}
            rx="25"
            ry="8"
            fill="#9a7d3e44"
          />
          <ellipse
            cx={player.x}
            cy={player.y}
            rx="27"
            ry="10"
            fill="none"
            stroke="#e17a61"
            strokeWidth="2"
          />
          <g
            transform={`translate(${player.x - PERSON_WIDTH / 2} ${player.y - PERSON_HEIGHT})`}
          >
            <PixelPerson
              appearance={department.owner.appearance}
              color={department.owner.color}
              walking={moving}
              waving={entering}
              direction={facing}
            />
          </g>
        </g>
      ),
    });
  return (
    <div className="office-world">
      <div className="world-instructions">
        <span>
          <MousePointer2 size={12} />
          {meeting ? (meeting.endedAt!==undefined?'회의를 마치고 자리로 복귀 중입니다':meeting.ventureId?`${VENTURE_NAME} · 대표 포함 ${meeting.attendees.length}명`:meeting.venue==='company'?'대표가 회사 라운지 전사 회의에 참석 중입니다':`포커스룸 회의 · 대표 포함 ${meeting.attendees.length}명`) : moving ? '대표가 이동 중입니다' : notice}
        </span>
        {department && (
          <div>
            <button
              disabled={entering||!!meeting}
              onClick={() => move(ownerHome)}
              title="대표실로 걸어가기"
            >
              <Navigation size={12} />내 자리
            </button>
            <button onClick={onCustomize}>
              <Shirt size={12} />내 캐릭터
            </button>
          </div>
        )}
      </div>
      <div className="scene-scroll scranton-scroll">
        <div
          className="office-scene scranton-scene refined-scene"
          style={
            { "--scene-zoom": zoom / 100 } as CSSProperties
          }
        >
          <svg
            ref={svgRef}
            className="room-art"
            viewBox={`0 0 ${WORLD} ${WORLD}`}
            shapeRendering="crispEdges"
            aria-label={`${departmentName} The Office 사무실 배치도`}
            onClick={clickFloor}
          >
            <RoomSurfaces id={id}/>
            {target && (
              <g className="walk-target">
                <ellipse
                  cx={target.x}
                  cy={target.y}
                  rx="13"
                  ry="5"
                  fill="#f3d99344"
                  stroke="#f7df9a"
                  strokeWidth="2"
                />
                <path
                  d={`M${target.x - 5} ${target.y}h10M${target.x} ${target.y - 4}v8`}
                  stroke="#f6e6ae"
                  strokeWidth="2"
                />
              </g>
            )}
            {layers
              .sort((a, b) => a.y - b.y)
              .map((l) => (
                <g key={l.key}>{l.node}</g>
              ))}
            <text
              x="580"
              y="1110"
              textAnchor="middle"
              className="scranton-caption"
            >
              PIXEL OFFICE
            </text>
          </svg>
          {stations.map(({ point: seatPoint, seat, position, label }) => {
            const m = members.find((m) => m.seat === seat);
            if(m && away.has(m.id))return null;
            const pose = m ? poses.get(m.id) : undefined;
            const point = pose?.point || (m && ["working", "handoff", "onboarding"].includes(m.status) ? workSeat(seat) : seatPoint);
            const health = m ? workHealth(m, workNow) : null;
            const result = m && pendingWorkResult(m);
            return m ? (
              <div
                className={`seat-overlay refined-seat ${selected === m.id ? "is-selected" : ""} ${pose ? "journey-seat" : ""}`}
                key={m.id}
                style={{
                  opacity: pose?.opacity ?? 1,
                  left: `${(point.x / WORLD) * 100}%`,
                  top: `${(point.y / WORLD) * 100}%`,
                }}
              >
                {result && <button
                  className={`work-result-badge ${result}`}
                  aria-label={`${m.name} ${result === 'attention' ? '확인 필요' : '업무 완료'} 결과 확인`}
                  title={(m.workResults || []).map(result => result.summary).join('\n')}
                  onClick={() => onReadResults(m.id, (m.workResults || []).map(result => result.id))}
                >
                  {result === 'attention' ? <AlertTriangle size={17} /> : <Check size={18} />}
                </button>}
                <button
                  title={m.externalSession?.label || health?.detail || statusLabels[m.status]}
                  className={`status-bubble ${m.status} ${health?.level || "normal"}`}
                  onClick={() => onSelect(m.id)}
                >
                  <i />
                  {m.journey?.kind === 'user-visit' ? '대표에게 질문 · 답변 대기' : m.journey?.kind === 'user-return' ? '대표 답변 후 복귀' : m.journey?.kind === 'share' ? `${m.journey.recipientName}에게 완료 공유` : m.journey?.kind === 'share-return' ? '완료 공유 후 복귀' : m.journey?.kind === 'report' ? (m.journey.purpose === 'question' ? '팀장에게 질문' : '팀장에게 업무 보고') : m.journey?.kind === 'return' ? (m.journey.purpose === 'question' ? '질문 후 자리로 복귀' : '보고 후 자리로 복귀') : pose?.packing
                    ? "짐을 챙기는 중"
                    : m.journey?.kind === 'vacation-departure'
                      ? '휴가 다녀올게요!'
                    : pose?.waving
                      ? m.journey?.kind === 'arrival' && m.generation > 1 ? '돌아왔어요! 👋' : '안녕하세요! 👋'
                      : pose?.walking
                        ? m.journey?.kind === "departure"
                          ? "잘 지내세요!"
                          : "자리로 이동 중"
                        : m.externalSession?.label || health?.label || (statusLabels[m.status] + workElapsed(m, workNow))}
                </button>
                <button
                  className="person-hitbox"
                  aria-label={`${m.name} 대화 열기`}
                  onClick={() => onSelect(m.id)}
                />
                <button
                  className="vacation-float"
                  title="휴가 복귀 후 새 대화에서 인수인계 확인"
                  aria-label={`${m.name} 휴가 보내기`}
                  disabled={
                    !!m.externalSession || !!m.journey || !["idle", "error"].includes(m.status)
                  }
                  onClick={() => onVacation(m.id)}
                >
                  <Plane size={10} />
                  <span>휴가</span>
                </button>
                  <button
                    className="dismiss-float"
                    aria-label={`${m.name} 해고`}
                    title="인수인계 후 해고 · 후임 자동 채용 없음"
                    disabled={
                      !!m.externalSession || !!m.journey || !["idle", "error"].includes(m.status)
                    }
                    onClick={() => onDismiss(m.id)}
                  >
                    <UserRoundX size={10} />
                    <span>해고</span>
                  </button>
                <button
                  className="member-nametag"
                  onClick={() => onSelect(m.id)}
                >
                  <strong>{m.name}</strong>
                  <span title={m.role}>{m.roleProfile?.id === 'qa' ? 'QA' : m.role}</span>
                </button>
              </div>
            ) : (
              <button
                className={`empty-seat scranton-empty refined-empty ${position}`}
                key={seat}
                style={{
                  opacity: pose?.opacity ?? 1,
                  left: `${(point.x / WORLD) * 100}%`,
                  top: `${((point.y - 8) / WORLD) * 100}%`,
                }}
                onClick={() => onHire(position, seat)}
                aria-label={
                  position === "manager"
                    ? "팀장 영입"
                    : position === "accountant"
                      ? "경리 영입"
                      : `${seat + 1}번 자리에 팀원 추가`
                }
              >
                <Plus size={10} />
                <span>
                  {position === "manager"
                    ? "팀장 영입"
                    : position === "accountant"
                      ? "경리 영입"
                      : label}
                </span>
              </button>
            );
          })}
          {department && !meeting && (
            <div
              className="owner-station refined-owner"
              style={{
                left: `${(player.x / WORLD) * 100}%`,
                top: `${(player.y / WORLD) * 100}%`,
              }}
            >
              <button
                className="owner-character-hit"
                onClick={ownerQuestions?onQuestions:onOwner}
                aria-label={ownerQuestions?"대표 질문 확인":"대표실 메모 열기"}
              />
              {ownerQuestions>0&&<button className="owner-question-bubble" onClick={onQuestions}>질문 {ownerQuestions}건</button>}
              <button className="owner-label" onClick={ownerQuestions?onQuestions:onOwner}>
                <Crown size={9} />
                <strong>{department.owner.name} · 대표</strong>
                <span>YOU</span>
              </button>
            </div>
          )}

          {department&&<div className="focus-meeting-control">
            {onVenture&&!meeting?.ventureId&&<button type="button" className="meeting-button venture-launch" onClick={onVenture} disabled={!!meeting}><Lightbulb size={13}/>{VENTURE_NAME}</button>}
            <MeetingButton venue="focus" meeting={meeting} onClick={()=>{
              if(!meeting){
                cancelAnimationFrame(frameRef.current);
                routeRef.current=[];setMoving(false);setTarget(undefined);setEntering(false);
              }
              onMeeting(playerRef.current,new Map([...poses].map(([id,pose])=>[id,pose.point])));
            }}/>
          </div>}
          {department && <button className="journal-cabinet" style={cabinetStyle(journalCabinet)} onClick={onJournal} aria-label="캐비닛 업무일지 열기" title="팀원별 업무일지"><span>업무일지</span></button>}
          {onVentureCabinet&&<button type="button" className="manager-team-cabinet venture-cabinet-prop" style={cabinetStyle(ideaCabinet)} onClick={onVentureCabinet}
            aria-label="신사업 본부 아이디어 캐비닛 열기" title="보관된 신사업 아이디어">
            <svg viewBox="0 0 65 85" aria-hidden="true" shapeRendering="crispEdges">
              <rect x="4" y="4" width="60" height="80" fill="#33483d44"/>
              <rect width="60" height="80" fill="#726646"/>
              <path d="M5 6h50v31H5zM5 42h50v31H5z" fill="#b3a075" stroke="#dacb9f" strokeWidth="2"/>
              <path d="M23 14h15M23 50h15" stroke="#f2e5b9" strokeWidth="3"/>
            </svg>
            <span>아이디어<br/>캐비닛</span>
          </button>}
          {department && <button className="executive-memo manager-todo" style={{left:`${285 / WORLD * 100}%`,top:`${285 / WORLD * 100}%`}} onClick={onTodo}><StickyNote size={12}/>To-Do</button>}
          {department && <button className="executive-memo erin-memo" style={{ left: `${(190 / WORLD) * 100}%`, top: `${(700 / WORLD) * 100}%` }} onClick={onErinNote}><StickyNote size={12} />에린 메모</button>}
          {department&&<button className="executive-memo accountant-guidelines" style={{left:`${320/WORLD*100}%`,top:`${520/WORLD*100}%`}} onClick={onAccountantGuidelines} aria-label="경리 지침 열기" title="Office 프로젝트 AGENTS.md"><StickyNote size={11}/>경리 지침</button>}
          {department&&<button className="manager-team-cabinet" style={{left:`${475/WORLD*100}%`,top:`${88/WORLD*100}%`,width:`${65/WORLD*100}%`,height:`${102/WORLD*100}%`}} onClick={onTeamJournal} aria-label="팀장실 팀 업무일지 열기" title="팀 업무 지시·보고서 보관함">
            <svg viewBox="0 0 65 102" aria-hidden="true" shapeRendering="crispEdges"><rect x="4" y="4" width="61" height="98" fill="#33483d44"/><rect width="61" height="98" fill="#74857b"/><path d="M4 4h53v88H4Z" fill="#b6c0ab"/><path d="M6 7h49v24H6ZM6 35h49v24H6ZM6 63h49v29H6Z" fill="#929f8b" stroke="#d7ddc7" strokeWidth="2"/><path d="M25 15h12M25 43h12M25 71h12" stroke="#e9e9d5" strokeWidth="3"/></svg><span>팀 업무<br/>일지</span>
          </button>}
          {department && <button className="department-guidelines-board" style={{left:`${972/WORLD*100}%`,top:`${335/WORLD*100}%`,width:`${100/WORLD*100}%`,height:`${90/WORLD*100}%`}} onClick={onGuidelines} aria-label={`${department.name} 부서 지침 게시판 열기`} title="부서 지침 · AGENTS.md">
            <svg viewBox="0 0 100 90" aria-hidden="true" shapeRendering="crispEdges"><rect x="3" y="4" width="97" height="86" fill="#33483d44"/><rect width="96" height="86" fill="#37474e"/><rect x="4" y="4" width="88" height="78" fill="#9fb7b7"/><path d="M8 12h80M8 73h80M12 8v70M84 8v70" stroke="#758b91" strokeWidth="2"/><rect x="14" y="15" width="30" height="38" fill="#e5eff0"/><rect x="52" y="12" width="29" height="37" fill="#f9fafb"/><path d="M20 27h18M20 34h16M20 41h18M58 25h17M58 32h15M58 39h17" stroke="#a8ae94" strokeWidth="2"/><rect x="26" y="12" width="5" height="6" fill="#a95141"/><rect x="64" y="9" width="5" height="6" fill="#587c7a"/></svg>
            <span>부서 지침</span>
          </button>}
          {department && <button className="executive-memo" style={{ left: "59%", top: "23%" }} onClick={onOwner}><StickyNote size={12} />대표실 메모</button>}
          {department&&deskBlocks.map(block=>{
            const name=deskBlockNames(department.deskBlockNames)[block.id];
            return <button key={block.id} className={`desk-block-nameplate ${name?'named':'unnamed'}`} data-desk-block={block.id} style={{left:`${block.x/WORLD*100}%`,top:`${block.y/WORLD*100}%`,width:`${block.w/WORLD*100}%`,height:`${block.h/WORLD*100}%`}} onClick={()=>onDeskBlocks(block.id)} aria-label={`${block.label} 이름 편집`} title={name?`${block.label} · ${name} · 눌러서 수정`:`${block.label} 이름 입력`}><span>{name||'팀 이름 입력'}</span></button>;
          })}
        </div>
      </div>
      {department&&compactBlocks&&<div className="desk-block-legend" aria-label="팀 이름 목록">{deskBlocks.map(block=>{
        const name=deskBlockNames(department.deskBlockNames)[block.id];
        return <button key={block.id} className={`desk-block-nameplate in-legend ${name?'named':'unnamed'}`} data-team-legend={block.id} onClick={()=>onDeskBlocks(block.id)} aria-label={`${block.label} 이름 편집`} title={`${block.label} · ${name||'팀 이름 입력'}`}><span>{name||'팀 이름 입력'}</span></button>;
      })}</div>}
    </div>
  );
}
