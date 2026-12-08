import {lazy, Suspense} from 'react';
import type {OfficeFloor} from '../electron/office-floors';
import type {LoungeGuard, Member} from './api';
import './office-building.css';
import BuildingStage from './BuildingStage';

const BuildingModel = lazy(() => import('./BuildingModel'));

export default function OfficeBuilding({floors, members, guard, onOpen}: {
  floors: readonly OfficeFloor[];
  members: readonly Member[];
  guard?: LoungeGuard;
  onOpen(floor: OfficeFloor): void;
}) {
  return <section className="building-overview" aria-labelledby="building-title">
    <header className="building-heading">
      <h1 id="building-title">Office 건물 전체</h1>
      <p>건물 옆에서 층별 업무 현황을 확인하고, 층을 눌러 이동할 수 있습니다.</p>
    </header>
    <Suspense fallback={<BuildingStage floors={floors} members={members} onOpen={onOpen}>
      <div className="building-model-viewport"><p className="building-model-message" role="status">3D 건물을 불러오는 중입니다.</p></div>
    </BuildingStage>}>
      <BuildingModel floors={floors} members={members} guard={guard} onOpen={onOpen}/>
    </Suspense>
    <p className="building-count-note">숫자는 팀원 수입니다. 완료와 확인 필요에는 미확인 결과를 반영합니다.</p>
  </section>;
}
