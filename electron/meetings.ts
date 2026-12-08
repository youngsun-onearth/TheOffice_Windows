import {findPath, isWalkable, ownerHome, stations, type Point} from './layout';
import {entryPoint, routeLength} from './choreography';
import {loungePath} from './lounge-choreography';
import type {Appearance, Department, Snapshot} from './types';

export type MeetingVenue = 'focus' | 'company';
type Posture = 'standing' | 'seated' | 'reclining';
type Place = Point & {posture:Posture; facing:1|-1};
export interface Attendee {
  id:string; name:string; department:string; role:string; color:number; appearance?:Appearance;
  place:Place; route:Point[]; home:Point; delay:number; duration:number; returnRoute?:Point[];
}
export interface Meeting {
  venue:MeetingVenue; departmentId?:string; attendees:Attendee[]; startedAt:number; endedAt?:number;
  duration:number; floorEnd:number;
  ventureId?:string;
}
export const meetingOwner = 'meeting-owner';
const speed = 310;
export function availableForMeeting(snapshot:Snapshot, sending:readonly string[] = []) {
  const occupied = new Set([...sending,...(snapshot.questions || []).map(question=>question.memberId)]);
  for (const run of snapshot.state.teamRuns || []) {
    if (!['running','planning','stopping'].includes(run.status)) continue;
    occupied.add(run.managerId);
    for (const task of run.tasks) {
      if (['running','reporting','questioning','sharing'].includes(task.status)) occupied.add(task.memberId);
    }
  }
  return snapshot.state.members.filter(m=>!occupied.has(m.id) && !m.ventureMeetingId && !m.dismissed && !m.archivedAt && !m.journey && m.workLogs?.at(-1)?.status!=='running' &&
    (m.status==='idle'||m.status==='error') && (!m.externalSession||m.externalSession.state==='idle'));
}

// Seven places follow the cushions. Standing places frame the island,
// leaving the doorway and the bottom edge of the room free.
const focusPlaces:[number,number,Posture][] = [
  [919,926,'seated'],[852,953,'reclining'],[844,883,'standing'],[1000,1001,'reclining'],
  [870,991,'seated'],[977,920,'seated'],[923,987,'seated'],[1022,947,'seated'],
  [904,877,'standing'],[1048,888,'standing'],[975,873,'standing'],[835,1050,'standing'],
  [893,1057,'standing'],[1012,1055,'standing'],
];
const forumPlaces:[number,number,Posture][] = [
  [540,270,'standing'],[195,327,'seated'],[720,325,'seated'],[342,271,'standing'],
  [925,439,'standing'],[198,454,'seated'],[719,454,'seated'],[362,521,'standing'],[558,522,'standing'],
];
function meetingPlace(venue:MeetingVenue,index:number):Place {
  type Location=[number,number,Posture];
  let location:Location;
  if (venue==='focus') {
    const extra=index-focusPlaces.length;
    location=focusPlaces[index] || [832+(extra%5)*50,1016-Math.floor(extra/5)*36,'standing'];
  } else {
    const extra=index-forumPlaces.length, row=Math.floor(extra/6), column=extra%6;
    location=forumPlaces[index] || [145+column*163+(row%2)*16,681+row*156+(column%2)*10,'standing'];
  }
  const [x,y,posture]=location;
  return {x,y,posture,facing:x<(venue==='focus'?940:535)?1:-1};
}
function travel(venue:MeetingVenue, start:Point, place:Place):Point[] {
  if (venue==='focus') {
    const nearFront=place.y>=967;
    const approach={x:place.x,y:nearFront?1014:889};
    // The final few steps onto a cushion are inside its furniture footprint.
    const door={x:991,y:872};
    return [start,...findPath(start,door),...findPath(door,approach),place];
  }
  // The front arcade is the common entrance between the department floors.
  const entrance={x:555,y:705};
  if (place.y>705) return [entrance,{x:place.x,y:705},place];
  const approach=place.posture==='seated'?{x:place.x+(place.x<535?56:-56),y:place.y}:place;
  return [entrance,...loungePath(entrance,approach),place];
}
export function summonMeeting(snapshot:Snapshot, venue:MeetingVenue, department:Department|undefined, origin:Point=ownerHome, sending:readonly string[]=[], origins:ReadonlyMap<string,Point>=new Map(), venture?:{id:string;memberIds:readonly string[]}):Meeting {
  const members=venture?venture.memberIds.flatMap(id=>snapshot.state.members.filter(member=>member.id===id))
    :availableForMeeting(snapshot,sending).filter(m=>venue==='company'||m.departmentId===department?.id||m.companion||m.position==='accountant');
  const owner=department?.owner;
  const departments=new Map(snapshot.state.departments.map(d=>[d.id,d.name]));
  const people=[{id:meetingOwner,name:owner?.name||'대표',department:'대표실',role:'대표',
    appearance:snapshot.state.ownerAppearance||owner?.appearance,color:owner?.color||0,origin,home:origin},
    ...members.map(m=>{
      const visiting=venture&&venue==='focus'&&m.departmentId!==department?.id&&!m.companion&&m.position!=='accountant';
      const home=visiting?entryPoint:stations.find(s=>s.seat===m.seat)?.point||ownerHome;
      return {id:m.id,name:m.name,department:departments.get(m.departmentId)||'공용',role:m.role,
        appearance:m.appearance,color:m.color,origin:origins.get(m.id)||home,home};
    })];
  const attendees=people.map(({origin,...person},i)=>{
    const place=meetingPlace(venue,i), route=travel(venue,origin,place);
    return {...person,place,route,delay:(i%9)*95,duration:routeLength(route)/speed*1000};
  });
  return {venue,departmentId:department?.id,attendees,startedAt:Date.now(),duration:Math.max(...attendees.map(a=>a.delay+a.duration)),floorEnd:Math.max(730,...attendees.map(a=>a.place.y+65)),...(venture?{ventureId:venture.id}:{})};
}
function elapsed(attendee:Attendee,meeting:Meeting,now:number) {
  return Math.max(0,Math.min(attendee.duration,now-meeting.startedAt-attendee.delay));
}
function alongRoute(route:Point[],distance:number){
  for(let i=1;i<route.length;i++){
    const a=route[i-1],b=route[i],length=Math.hypot(b.x-a.x,b.y-a.y);
    if(distance<length){
      const t=distance/length;
      return {point:{x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t},direction:b.x<a.x?-1:1,previous:i-1};
    }
    distance-=length;
  }
  return {point:route[route.length-1],direction:1,previous:route.length-1};
}
export function dismissMeeting(meeting:Meeting,now=Date.now()):Meeting {
  const attendees=meeting.attendees.map(a=>{
    const time=elapsed(a,meeting,now);
    const {point,previous}=alongRoute(a.route,time*speed/1000);
    let returnRoute=[point,...a.route.slice(0,previous+1).reverse()];
    // A companion can be called while walking in with the owner. Return to
    // the assigned desk even if that arrival animation has since finished.
    if(meeting.venue==='focus' && (a.home.x!==a.route[0].x || a.home.y!==a.route[0].y)){
      const exit=returnRoute.findIndex(p=>isWalkable(p));
      if(exit>=0){
        const path=findPath(returnRoute[exit],a.home);
        if(path.length)returnRoute=[...returnRoute.slice(0,exit+1),...path];
      }
    }
    return {...a,returnRoute,duration:routeLength(returnRoute)/speed*1000};
  });
  return {...meeting,attendees,endedAt:now,duration:Math.max(0,...attendees.map(a=>a.duration))};
}
export function attendeePose(attendee:Attendee,meeting:Meeting,now:number) {
  const returning=meeting.endedAt!==undefined;
  const time=returning?Math.max(0,now-meeting.endedAt!):elapsed(attendee,meeting,now);
  const done=time>=attendee.duration;
  const settled=done&&!returning;
  const route=attendee.returnRoute||attendee.route;
  const {point,direction}=done?{point:route[route.length-1],direction:attendee.place.facing}:alongRoute(route,time*speed/1000);
  return {point,direction,posture:settled?attendee.place.posture:'standing' as Posture,
    walking:!done&&time>0,home:returning&&done,settled};
}
