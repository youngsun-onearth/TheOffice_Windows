import { Atrium, AtriumBench, StoneTable } from './Atrium';
import { atriumPlan } from './atrium-design';
import {attendeePose,type Meeting} from '../electron/meetings';
import {VENTURE_NAME} from '../electron/venture-types';
import {MeetingPerson,MeetingButton,useMeetingClock} from './MeetingScene';
import { StudioMaterials } from './StudioInterior';
import {useEffect,useId,useRef,useState,type MouseEvent,type ReactNode} from 'react';
import {ClipboardCheck,LayoutGrid,MousePointer2,Plus,ShieldCheck,StickyNote,UserRoundCog} from 'lucide-react';
import {LOUNGE_WIDTH,LOUNGE_GUARD_SEAT,loungeAtDesk,loungeFurniture,loungeMovement,loungeMovePose,type LoungePoint} from '../electron/lounge-choreography';
import {api,type LoungeGuard} from './api';
import {PixelPerson,PERSON_WIDTH,PERSON_HEIGHT} from './Characters';
import {RoomPlant,RoomChair,RoomDesk,RoomCabinet} from './OfficeScene';
import LoungeGuardHire from './LoungeGuardHire';

type Move=NonNullable<ReturnType<typeof loungeMovement>>;
export default function LoungeScene({count,guard,onBoard,onNote,meeting,onMeeting}:{count:number;meeting?:Meeting;onMeeting:()=>void;guard?:LoungeGuard;onBoard:()=>void;onNote:()=>void}){
  const id=useId().replace(/:/g,''),svg=useRef<SVGSVGElement>(null);
  const [point,setPoint]=useState<LoungePoint>(guard?.location||LOUNGE_GUARD_SEAT),pointRef=useRef(point),guardRef=useRef(guard);guardRef.current=guard;
  const [moving,setMoving]=useState(false),[direction,setDirection]=useState(1),[target,setTarget]=useState<LoungePoint>(),[hiring,setHiring]=useState(false),[notice,setNotice]=useState('빈 바닥을 클릭하면 경비원이 이동합니다');
  const motion=useRef<Move|undefined>(undefined),frame=useRef(0);
  const save=(p:LoungePoint)=>{const current=guardRef.current;if(current)void api.setLoungeGuardLocation(current.id,p).catch(e=>setNotice(`위치 저장 실패: ${e.message}`));};
  useEffect(()=>{
    cancelAnimationFrame(frame.current);motion.current=undefined;const start=guard?.location||LOUNGE_GUARD_SEAT;pointRef.current={...start};setPoint({...start});setMoving(false);setTarget(undefined);
    setNotice(guard?'빈 바닥을 클릭하면 경비원이 이동합니다':'경비원을 고용해 라운지 데스크에 배치하세요');
    return()=>{cancelAnimationFrame(frame.current);if(motion.current&&guard)void api.setLoungeGuardLocation(guard.id,pointRef.current).catch(()=>{});};
  },[guard?.id]);
  const advance=()=>{
    const move=motion.current;if(!move)return;
    const pose=loungeMovePose(move,Date.now());pointRef.current=pose.point;setPoint(pose.point);setDirection(pose.direction);
    if(pose.done){motion.current=undefined;setMoving(false);setTarget(undefined);save(pose.point);setNotice(loungeAtDesk(pose.point)?'경비 데스크에 앉아 대기 중입니다':'도착했습니다 · 다른 바닥을 클릭하면 다시 이동합니다');}
    else frame.current=requestAnimationFrame(advance);
  };
  const move=(destination:LoungePoint)=>{
    if(!guardRef.current){setNotice('먼저 경비원을 고용해 주세요');return;}
    const next=loungeMovement(pointRef.current,destination);if(!next){setNotice('가구나 벽 대신 빈 라운지 바닥을 선택해 주세요');return;}
    cancelAnimationFrame(frame.current);motion.current=next;setTarget(destination);setMoving(true);setNotice('이동 중 · 다른 바닥을 클릭하면 목적지를 바꿉니다');frame.current=requestAnimationFrame(advance);
  };
  const floor=(e:MouseEvent<SVGSVGElement>)=>{
    if((e.target as Element).closest('[data-lounge-guard],[data-meeting-person]'))return;
    const element=svg.current,matrix=element?.getScreenCTM();if(!element||!matrix)return;
    const screen=element.createSVGPoint();screen.x=e.clientX;screen.y=e.clientY;const local=screen.matrixTransform(matrix.inverse());move({x:Math.round(local.x),y:Math.round(local.y)});
  };
  const seated=!!guard&&!moving&&loungeAtDesk(point),get=(name:string)=>loungeFurniture.find(f=>f.id===name)!;
  const desk=get('desk'),table=get('table');
  const gathering=meeting?.venue==='company'?meeting:undefined;
  const clock=useMeetingClock(gathering);
  const floorEnd=gathering?.floorEnd||atriumPlan.floorEnd;
  const sceneTop=gathering?-80:-150;
  const sceneHeight=floorEnd-sceneTop+16;
  const layers:{id:string;depth:number;node:ReactNode}[]=[
    {id:'west-plant',depth:180,node:<RoomPlant x={115} y={165}/>},
    {id:'east-plant',depth:670,node:<RoomPlant x={1020} y={650}/>},
    ...['sofa-west','sofa-east'].map(name=>{const sofa=get(name);return {id:name,depth:sofa.y+sofa.h,node:<AtriumBench id={id} bounds={sofa} east={name==='sofa-east'}/>};}),
    {id:'cabinet',depth:175,node:<RoomCabinet x={1005} y={115} w={40} h={60}/>},
    {id:'table',depth:table.y+table.h,node:<StoneTable bounds={table} id={id}/>},
    {id:'desk',depth:desk.y+desk.h,node:<g className="lounge-security-desk"><RoomDesk desk={desk} occupied={!!guard} id={id}/><text x={desk.x+desk.w/2} y={desk.y+desk.h+45} textAnchor="middle" fontSize="11" letterSpacing="2" fill="#46555a">SECURITY DESK</text></g>},
  ];
  if(!seated)layers.push({id:'guard-chair',depth:LOUNGE_GUARD_SEAT.y-1,node:<RoomChair x={LOUNGE_GUARD_SEAT.x} y={LOUNGE_GUARD_SEAT.y-6}/>});
  if(guard)layers.push({id:'guard',depth:point.y,node:<g data-lounge-guard={guard.id} className="lounge-guard-character" data-phase={moving?'walking':seated?'seated':'standing'} data-x={point.x.toFixed(2)} data-y={point.y.toFixed(2)}>
    <ellipse cx={point.x} cy={point.y} rx="24" ry="7" fill="#20333c38"/>
    <g transform={`translate(${point.x-PERSON_WIDTH/2} ${point.y-PERSON_HEIGHT})`}><PixelPerson appearance={guard.appearance} seated={seated} facing="back" working={false} walking={moving} direction={direction}/></g>
    {gathering&&<foreignObject x={point.x-78} y={point.y+4} width="156" height="54" className="forum-nameplate"><div><strong>{guard.name}</strong><span>회사 라운지 · 경비</span></div></foreignObject>}
  </g>});
  if(gathering)for(const person of gathering.attendees){
    const pose=attendeePose(person,gathering,clock);
    if(pose.home)continue;
    const depth=pose.posture==='seated'?Math.max(471,pose.point.y)+pose.point.y/10000:pose.point.y;
    layers.push({id:'guest-'+person.id,depth,node:<MeetingPerson person={person} pose={pose} company/>});
  }
  return <div className={`lounge-room-shell${gathering?' forum-in-session':''}`}>
    <header className="lounge-room-toolbar"><span><LayoutGrid size={15}/>회사 라운지</span><div><MeetingButton venue="company" meeting={meeting} onClick={onMeeting}/>{guard&&<button className="button" disabled={seated} onClick={()=>move(LOUNGE_GUARD_SEAT)}>데스크로 복귀</button>}<button className="button" onClick={()=>setHiring(true)}><UserRoundCog size={13}/>{guard?'경비 캐릭터 변경':'경비원 고용'}</button></div></header>
    <div className="forum-scroll"><section className="lounge-scene lounge-space lounge-office-style" aria-label="2.5D 회사 라운지">
      <svg ref={svg} viewBox={`30 ${sceneTop} ${LOUNGE_WIDTH-60} ${sceneHeight}`} role="img" aria-label="사무실과 같은 픽셀 디자인의 2.5D 라운지 배치도" shapeRendering="crispEdges" onClick={floor}>
        <StudioMaterials id={id}/>
        <Atrium id={id} floorEnd={floorEnd}/>
        {target&&<g className="walk-target" transform={`translate(${target.x} ${target.y})`}><ellipse rx="20" ry="7" fill="none" stroke="#efcf8a" strokeWidth="2"/><circle r="3" fill="#e4c477"/></g>}
        {layers.sort((a,b)=>a.depth-b.depth).map(layer=><g key={layer.id} data-lounge-object={layer.id} data-depth={layer.depth}>{layer.node}</g>)}

      </svg>
      <button className="lounge-wall-board" style={{top:`${(30-sceneTop)/sceneHeight*100}%`,height:`${60/sceneHeight*100}%`}} onClick={onBoard}><ClipboardCheck size={15}/><strong>완료 업무</strong><span>{count}건 · 전 부서</span></button>
      <button className="lounge-note-prop" style={{top:`${(table.y+35-sceneTop)/sceneHeight*100}%`}} onClick={onNote}><StickyNote size={13}/><span>통합 메모장</span></button>
      {!guard&&<button className="lounge-empty-guard" style={{top:`${(275-sceneTop)/sceneHeight*100}%`}} onClick={()=>setHiring(true)}><Plus size={12}/>경비원 고용</button>}
      {!gathering&&<span className="lounge-guard-label"><ShieldCheck size={12}/><strong>{guard?.name||'경비원 미고용'}</strong><span>{guard?(moving?'이동 중':seated?'데스크 착석 중':'대기 중'):'캐릭터를 선택해 고용하세요'}</span></span>}
    </section></div>
    <footer className="lounge-room-status" role="status"><MousePointer2 size={13}/>{gathering?`${gathering.ventureId?VENTURE_NAME:'전사 회의'} · 대표 포함 ${gathering.attendees.length}명 · ${gathering.endedAt===undefined?'소집':'복귀 중'}`:notice}</footer>
    {hiring&&<LoungeGuardHire guard={guard} onClose={()=>setHiring(false)}/>}
  </div>;
}
