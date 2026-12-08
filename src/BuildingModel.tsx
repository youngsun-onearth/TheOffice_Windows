import {useEffect, useRef, useState, type KeyboardEvent, type PointerEvent} from 'react';
import {RotateCcw} from 'lucide-react';
import type {OfficeFloor} from '../electron/office-floors';
import {statusLabels} from './OfficeScene';
import type {LoungeGuard, Member} from './api';
import BuildingStage from './BuildingStage';
import type {FloorProjection} from './building-floor-layout';
import {buildingMemberSeated, buildingMemberTyping, createBuildingScene, type BuildingHit} from './building-scene';
import {buildingOccupants} from './building-geometry';

type Drag = {id: number; x: number; y: number; moved: boolean};

export default function BuildingModel({floors, members, guard, onOpen}: {
  floors: readonly OfficeFloor[];
  members: readonly Member[];
  guard?: LoungeGuard;
  onOpen(floor: OfficeFloor): void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<ReturnType<typeof createBuildingScene> | undefined>(undefined);
  const drag = useRef<Drag | undefined>(undefined);
  const [dragging, setDragging] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const [projection, setProjection] = useState<FloorProjection>();
  const [hover, setHover] = useState<{floor: number; memberId?: string}>();
  const occupants = buildingOccupants(floors, members);
  const currentFloor = floors.find(floor => floor.number === hover?.floor);
  const currentWorker = occupants.find(({member}) => member.id === hover?.memberId)?.member;
  const workerStatus = (member: Member) => member.ventureMeetingId ? '회의 참여 중' : statusLabels[member.status];

  useEffect(() => {
    if (!host.current) return;
    try {
      scene.current = createBuildingScene(host.current, () => setReady(true), () => setError(true), setProjection);
    } catch {
      setError(true);
    }
    return () => {
      scene.current?.dispose();
      scene.current = undefined;
    };
  }, []);
  useEffect(() => {
    scene.current?.update(floors, members, guard);
  }, [floors, members, guard]);
  useEffect(() => {
    if (error) {
      scene.current?.dispose();
      scene.current = undefined;
    }
  }, [error]);

  function describe(hit?: BuildingHit) {
    const position = hit ? {floor: hit.floor.number, memberId: hit.member?.id} : undefined;
    setHover(current => current?.floor === position?.floor && current?.memberId === position?.memberId ? current : position);
  }

  function down(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary || !scene.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {id: event.pointerId, x: event.clientX, y: event.clientY, moved: false};
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const stream = drag.current;
    if (!stream || stream.id !== event.pointerId) {
      if (event.pointerType === 'mouse') describe(scene.current?.pick(event.clientX, event.clientY));
      return;
    }
    const dx = event.clientX - stream.x, dy = event.clientY - stream.y;
    if (!stream.moved && Math.hypot(dx, dy) < 4) return;
    if (!stream.moved) {
      stream.moved = true;
      setDragging(true);
      setHover(undefined);
    }
    scene.current?.rotate(-dx * 0.009, dy * 0.006);
    stream.x = event.clientX;
    stream.y = event.clientY;
  }

  function up(event: PointerEvent<HTMLDivElement>) {
    const stream = drag.current;
    if (!stream || stream.id !== event.pointerId) return;
    drag.current = undefined;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (stream.moved || event.type === 'pointercancel') return;
    const hit = scene.current?.pick(event.clientX, event.clientY);
    if (hit && (hit.floor.kind !== 'interactive' || hit.floor.department)) onOpen(hit.floor);
  }

  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    const adjustment: Partial<Record<string,[number,number]>> = {
      ArrowLeft: [-0.18, 0], ArrowRight: [0.18, 0], ArrowUp: [0, 0.087], ArrowDown: [0, -0.087],
    };
    const delta = adjustment[event.key];
    if (delta) scene.current?.rotate(...delta);
    else if (event.key === 'Home') scene.current?.reset();
    else return;
    event.preventDefault();
    setHover(undefined);
  }

  return <section className="building-model" aria-label="건물 3D 보기" data-ready={ready && !error}>
    <BuildingStage floors={floors} members={members} projection={!error && projection?.floors.length === floors.length ? projection : undefined} onOpen={onOpen}>
      <div className="building-model-viewport" data-dragging={dragging} role="group" tabIndex={error ? undefined : 0}
        aria-label="회전 가능한 Office 건물" aria-describedby="building-orbit-help"
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onLostPointerCapture={() => {drag.current = undefined; setDragging(false);}}
        onPointerLeave={() => setHover(undefined)} onKeyDown={keyboard}>
        <div className="building-model-render" ref={host}/>
        {error && <p className="building-model-message" role="status">3D 건물을 표시할 수 없습니다. 층별 현황에서 각 층으로 이동할 수 있습니다.</p>}
        {!ready && !error && <p className="building-model-message" role="status">3D 건물을 불러오는 중입니다.</p>}
        {ready && !error && currentFloor && <div className="building-model-hover" role="status">
          <span>{currentFloor.number}층 · {currentFloor.name}</span>
          {currentWorker && <strong>{currentWorker.name} · {workerStatus(currentWorker)}</strong>}
        </div>}
      </div>
    </BuildingStage>
    <div className="building-model-tools">
      <p id="building-orbit-help">마우스로 드래그하거나 방향키를 눌러 건물을 회전하세요.</p>
      <button type="button" className="button subtle" disabled={!ready || error} onClick={() => {
        scene.current?.reset();
        setHover(undefined);
      }}><RotateCcw size={14}/>기본 시점</button>
    </div>
    <ul className="building-occupants" aria-label="3D 건물 안 팀원">
      {occupants.map(({member, floor}) => <li key={member.id} data-building-member={member.id}
        data-floor={floor.number} data-seated={buildingMemberSeated(member)} data-typing={buildingMemberTyping(member)}>
        {floor.number}층 · {member.name} · {workerStatus(member)}
      </li>)}
    </ul>
  </section>;
}
