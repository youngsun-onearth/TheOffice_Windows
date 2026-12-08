import {ChevronRight, Coffee} from 'lucide-react';
import type {ReactNode, CSSProperties} from 'react';
import type {OfficeFloor} from '../electron/office-floors';
import {departmentWorkCounts} from '../electron/work-results';
import type {Member} from './api';
import {alignFloorLabels, type FloorProjection} from './building-floor-layout';

const FLOOR_LABEL_HEIGHT = 54;
const statuses = [
  ['running', '진행 중'],
  ['completed', '완료'],
  ['attention', '확인'],
] as const;

function BuildingFloorLabels({floors, members, projection, onOpen}: {
  floors: readonly OfficeFloor[];
  members: readonly Member[];
  projection?: FloorProjection;
  onOpen(floor: OfficeFloor): void;
}) {
  const labels = projection && alignFloorLabels(projection, FLOOR_LABEL_HEIGHT);
  const membersByDepartment = new Map<string, Member[]>();
  for (const member of members) {
    if (member.archivedAt || member.dismissed) continue;
    const department = membersByDepartment.get(member.departmentId) ?? [];
    department.push(member);
    membersByDepartment.set(member.departmentId, department);
  }
  return <ol aria-label="Office 층별 현황" className="building-floors" data-anchored={!!projection} reversed>
    {floors.slice().reverse().map(floor => {
      const lounge = floor.kind === 'lounge';
      const inactive = floor.kind === 'interactive' && !floor.department;
      const counts = departmentWorkCounts(membersByDepartment.get(floor.department?.id ?? '') ?? []);
      const position = labels?.get(floor.number);
      const label = `${floor.number}층 ${floor.name}${inactive ? ', 부서 미등록' : lounge ? '' :
        `, 진행 중 ${counts.running}명, 완료 미확인 ${counts.completed}명, 확인 필요 ${counts.attention}명`}`;
      return <li key={floor.department?.id ?? floor.kind} value={floor.number} data-floor={floor.number} data-kind={floor.kind}
        style={position && {top: position.top}}>
        {position && <span className="building-floor-leader" aria-hidden="true" style={{
          width: position.width, transform: `rotate(${position.angle}rad)`,
        }}/>}
        <button className="building-floor" type="button" aria-label={label} title={label} disabled={inactive} onClick={() => onOpen(floor)}>
          <span className="building-floor-number">{floor.number}<small>층</small></span>
          <span className="building-floor-name">
            {lounge && <Coffee size={13} aria-hidden="true"/>}
            <strong>{floor.name}</strong>
          </span>
          {!inactive && <ChevronRight className="building-floor-arrow" size={13} aria-hidden="true"/>}
          {inactive ? <small className="building-floor-detail">부서 미등록</small>
            : floor.kind === 'venture' && !floor.department ? <small className="building-floor-detail">아이디어 캐비닛</small>
            : !lounge && <span className="building-counts" aria-hidden="true">
              {statuses.map(([status, name]) => <span className={`building-count ${status}`} key={status}>
                <small>{name}</small><strong>{counts[status]}</strong>
              </span>)}
            </span>}
        </button>
      </li>;
    })}
  </ol>;
}

export default function BuildingStage({floors, members, projection, onOpen, children}: {
  floors: readonly OfficeFloor[];
  members: readonly Member[];
  projection?: FloorProjection;
  onOpen(floor: OfficeFloor): void;
  children: ReactNode;
}) {
  const height = floors.length * (FLOOR_LABEL_HEIGHT + 5) + 30;
  return <div className="building-stage" style={{
    '--floor-label-height': `${FLOOR_LABEL_HEIGHT}px`, '--floor-stack-height': `${height}px`,
  } as CSSProperties}>
    {children}
    <BuildingFloorLabels floors={floors} members={members} projection={projection} onOpen={onOpen}/>
  </div>;
}
