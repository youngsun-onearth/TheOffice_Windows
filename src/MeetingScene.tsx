import {useEffect,useState} from 'react';
import {UsersRound} from 'lucide-react';
import {attendeePose, type Attendee, type Meeting, type MeetingVenue} from '../electron/meetings';
import {PixelPerson,PERSON_WIDTH,PERSON_HEIGHT} from './Characters';

export function useMeetingClock(meeting?:Meeting) {
  const [clock,setClock]=useState(Date.now);
  const start=meeting?.endedAt??meeting?.startedAt, duration=meeting?.duration;
  useEffect(()=>{
    if(start===undefined||duration===undefined)return;
    let frame=0;
    const tick=()=>{
      const now=Date.now();setClock(now);
      if(now<start+duration)frame=requestAnimationFrame(tick);
    };
    tick();return ()=>cancelAnimationFrame(frame);
  },[start,duration]);
  return Math.max(clock,meeting?.endedAt??meeting?.startedAt??0);
}

export function MeetingButton({meeting,venue,onClick}:{meeting?:Meeting;venue:MeetingVenue;onClick:()=>void}){
  const label=meeting?.endedAt!==undefined?'자리로 복귀 중':meeting?.ventureId?'회의 진행 보기':meeting?'회의 마침':venue==='company'?'전사 회의 소집':'회의 소집';
  const title=meeting?(meeting.ventureId?'신사업 발굴 회의':meeting.venue==='company'?'회사 라운지 전사 회의':'부서 포커스룸 회의'):'대표와 업무 중이 아닌 팀원이 모입니다';
  return <button type="button" className="meeting-button" onClick={onClick} disabled={meeting?.endedAt!==undefined} title={title}><UsersRound size={13}/>{label}</button>;
}

export function MeetingPerson({person,pose,company,onSelect}:{person:Attendee;pose:ReturnType<typeof attendeePose>;company:boolean;onSelect?:()=>void}){
  const {point,walking,settled,posture}=pose;
  const direction=settled?person.place.facing:pose.direction;
  const caption=[person.name,person.department,person.role].join(' · ');
  return <g transform={`translate(${point.x} ${point.y})`} data-meeting-person={person.id}
    data-pose={walking?'walking':posture} aria-label={caption} role={onSelect?'button':'img'} tabIndex={onSelect?0:undefined}
    onClick={onSelect?e=>{e.stopPropagation();onSelect();}:undefined}
    onKeyDown={onSelect?e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelect();}}:undefined}>
    <title>{caption}</title>
    <ellipse cy="-1" rx={posture==='reclining'?40:23} ry="7" fill="#223a3c32"/>
    <g transform={posture==='reclining'?`translate(${-direction*18} -3) rotate(${direction*62}) scale(1 .88)`:undefined}>
      <g transform={`translate(${-PERSON_WIDTH/2} ${-PERSON_HEIGHT})`}>
        <PixelPerson color={person.color} appearance={person.appearance} walking={walking} direction={direction}
          cushionSeat={posture==='seated'} seated={posture==='seated'} facing={person.place.facing===1?'right':'left'}/>
      </g>
    </g>
    {settled&&company&&<foreignObject x="-78" y="4" width="156" height="58" className="forum-nameplate">
      <div><strong>{person.name}</strong><span>{person.department}</span><span className="forum-role">{person.role}</span></div>
    </foreignObject>}
  </g>;
}
