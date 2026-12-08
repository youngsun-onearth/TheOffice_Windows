import {test} from 'node:test';
import assert from 'node:assert/strict';
import {attendeePose,availableForMeeting,dismissMeeting,meetingOwner,summonMeeting} from './meetings';
import {stations,isWalkable} from './layout';
import {loungeClearLine} from './lounge-choreography';
import type {Department,Member,Snapshot} from './types';

const dept={id:'a',name:'디자인',owner:{name:'대표'}} as Department;
const member=(id:string,extra:Partial<Member>={}):Member=>({id,name:id,role:'개발',status:'idle',departmentId:'a',seat:0,...extra} as Member);
function snapshot(members:Member[]):Snapshot {
  return {state:{members,departments:[dept,{...dept,id:'b',name:'운영'}]}} as Snapshot;
}
test('meeting takes idle participants, including confirmed external idle, but excludes busy/uncertain sessions and in-flight team roles',()=>{
  const s=snapshot([member('idle'),member('external idle',{externalSession:{state:'idle',label:'',checkedAt:0}}),
    member('working',{status:'working'}),member('approval',{status:'approval'}),member('question',{status:'question'}),
    member('error',{status:'error'}),member('unknown',{externalSession:{state:'unknown',label:'',checkedAt:0}}),
    member('handoff',{status:'handoff'}),member('retiring',{status:'retiring'}),member('onboarding',{status:'onboarding'}),
    ...['manager','reporting','waiting for assignment','sending','visiting'].map(id=>member(id))]);
  s.questions=[{memberId:'visiting'} as NonNullable<Snapshot['questions']>[number]];
  s.state.teamRuns=[{status:'running',managerId:'manager',tasks:[{memberId:'reporting',status:'reporting'},{memberId:'waiting for assignment',status:'pending'}]} as NonNullable<Snapshot['state']['teamRuns']>[number]];
  assert.deepEqual(availableForMeeting(s,['sending']).map(m=>m.id),['idle','external idle','error','waiting for assignment']);
});
test('full focus room has a single owner, distinct places and three postures, and everyone retraces their actual progress on early dismissal',()=>{
  const people=stations.map(s=>member(String(s.seat),{seat:s.seat,...(s.seat===9?{departmentId:'b',companion:true}:{})}));
  const s=snapshot([...people,member('outside',{departmentId:'b'})]);
  const meeting=summonMeeting(s,'focus',dept,{x:615,y:450},[],new Map([['9',{x:85,y:190}]]));
  assert.equal(meeting.attendees.length,14);
  assert.equal(meeting.attendees[0].id,meetingOwner);
  assert.equal(meeting.attendees.some(a=>a.id==='outside'),false);
  assert.equal(new Set(meeting.attendees.map(a=>a.place.x+','+a.place.y)).size,14);
  assert.equal(new Set(meeting.attendees.map(a=>a.place.posture)).size,3);
  const end=dismissMeeting(meeting,meeting.startedAt+1100);
  for(const a of meeting.attendees){
    assert.ok(a.route.length>2);
    if(a.place.posture==='standing')assert.ok(isWalkable(a.place),'standing attendees need clear floor space');
    const arrived=attendeePose(a,meeting,meeting.startedAt+meeting.duration+1);
    assert.ok(arrived.settled);assert.equal(arrived.point.x,a.place.x);assert.equal(arrived.point.y,a.place.y);
    const returning=end.attendees.find(b=>b.id===a.id)!;
    assert.deepEqual(attendeePose(a,meeting,end.endedAt!).point,attendeePose(returning,end,end.endedAt!).point);
    const home=attendeePose(returning,end,end.endedAt!+end.duration+1);
    assert.ok(home.home);
    assert.deepEqual(home.point,a.home);
  }
});
test('company seating expands for all departments without duplicating shared staff and always includes the owner',()=>{
  const s=snapshot(Array.from({length:74},(_,i)=>member('staff-'+i,{departmentId:i%2?'b':'a',companion:i===4})));
  const meeting=summonMeeting(s,'company',dept);
  assert.equal(meeting.attendees.length,75);assert.equal(new Set(meeting.attendees.map(a=>a.id)).size,75);
  assert.equal(new Set(meeting.attendees.map(a=>a.place.x+','+a.place.y)).size,75);
  assert.ok(meeting.floorEnd>1500);
  for(const guest of meeting.attendees.filter(a=>a.place.y<=705)){
    // The final seated step places the character on the sofa itself.
    const aisle=guest.place.posture==='seated'?guest.route.slice(0,-1):guest.route;
    assert.ok(aisle.length>=2);
    assert.ok(aisle.slice(1).every((point,i)=>loungeClearLine(aisle[i],point)),'meeting paths must go around the central table');
  }
  assert.equal(meeting.attendees[2].department,'운영');
  assert.equal(summonMeeting(snapshot([]),'company',undefined).attendees[0].role,'대표');
});
