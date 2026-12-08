import {useEffect, useState, type ReactNode} from 'react';
import {Archive, Lightbulb, Play, Square, X} from 'lucide-react';
import {api, type Snapshot} from './api';
import {canJoinVenture, isActiveVenture, venturePhaseLabel, venturePhases, VENTURE_HQ, VENTURE_NAME} from '../electron/venture-types';
import type {VentureIdea, VentureMeeting, VentureRequest, VentureSignal} from '../electron/venture-types';

function VentureDialog({title, subtitle, onClose, children}: {
  title: string; subtitle?: string; onClose(): void; children: ReactNode;
}) {
  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);

  return <div className="modal-backdrop" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="work-journal-dialog venture-dialog" role="dialog" aria-modal="true" aria-label={title}>
      <header>
        <div><h2><Lightbulb size={19}/>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
        <button type="button" className="icon-button" aria-label={`${title} 닫기`} onClick={onClose}><X size={18}/></button>
      </header>
      {children}
    </section>
  </div>;
}

export function VentureSetup({snapshot, departmentId, lastMeeting, onView, onStarted, onClose}: {
  snapshot: Snapshot; departmentId: string; lastMeeting?: VentureMeeting;
  onView(id: string): void; onStarted(id: string, memberCount: number): void; onClose(): void;
}) {
  const {state, connection} = snapshot;
  const available = state.members.filter(canJoinVenture);
  const ids = new Set(available.map(member => member.id));
  const [facilitator, setFacilitator] = useState(() => available.find(member => member.departmentId === departmentId && member.position === 'manager')?.id || '');
  const [selected, setSelected] = useState<string[]>([]);
  const [topic, setTopic] = useState('');
  const [filter, setFilter] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const attendees = selected.filter(id => ids.has(id) && id !== facilitator);
  const everyone = available.filter(member => member.id !== facilitator);
  const allSelected = everyone.length > 0 && attendees.length === everyone.length;
  const ready = !pending && !!topic.trim() && ids.has(facilitator) && attendees.length >= 2 && connection.status === 'connected';
  const departmentName = state.departments.find(department => department.id === departmentId)?.name;
  const caption = (id: string) => state.departments.find(department => department.id === id)?.name || '공용';

  async function start() {
    if (!ready) return;
    setPending(true);
    setError('');
    const request: VentureRequest = {departmentId, topic, facilitatorId: facilitator, memberIds: attendees};
    try { onStarted(await api.startVenture(request), attendees.length + 1); }
    catch (error) { setError((error as Error).message); }
    finally { setPending(false); }
  }

  return <VentureDialog title={VENTURE_NAME} subtitle={`${departmentName || '포커스룸'} · 부서에 관계없이 참석자를 선택합니다.`} onClose={onClose}>
    <form className="venture-body venture-setup" onSubmit={event => {event.preventDefault(); void start();}}>
      <label className="venture-field">발굴 주제
        <textarea autoFocus rows={2} maxLength={1600} value={topic} onChange={event => setTopic(event.target.value)} placeholder="탐색할 고객, 시장 또는 활용할 자산을 입력하세요."/>
      </label>
      <label className="venture-field">진행자
        <select value={facilitator} onChange={event => {
          const id = event.target.value;
          setFacilitator(id);
          setSelected(current => current.filter(memberId => memberId !== id));
        }}>
          <option value="">진행자 선택</option>
          {state.members.map(member => <option key={member.id} value={member.id} disabled={!ids.has(member.id)}>
            {member.name} · {member.role} · {caption(member.departmentId)}
          </option>)}
        </select>
      </label>
      <fieldset className="venture-roster">
        <legend>참석자 {attendees.length}명 선택</legend>
        <div className="venture-roster-toolbar">
          <input type="search" aria-label="팀원·역할·부서 검색" placeholder="이름, 역할, 부서 검색" value={filter} onChange={event => setFilter(event.target.value)}/>
          <button type="button" className="button subtle" disabled={!everyone.length} onClick={() => setSelected(allSelected ? [] : everyone.map(member => member.id))}>
            {allSelected ? '전체 해제' : '대기 팀원 전체 선택'}
          </button>
        </div>
        <div className="venture-options">
          {state.members.filter(member => member.id !== facilitator
            && [member.name, member.role, caption(member.departmentId)].some(value => value.toLowerCase().includes(filter.trim().toLowerCase())))
            .map(member => <label key={member.id} className="venture-option">
              <input type="checkbox" checked={attendees.includes(member.id)} disabled={!ids.has(member.id)} onChange={event => {
                const checked = event.target.checked;
                setSelected(current => checked ? [...current, member.id] : current.filter(id => id !== member.id));
              }}/>
              <span><strong>{member.name}</strong><small>{member.role} · {caption(member.departmentId)}</small></span>
              {!ids.has(member.id) && <small>참석 불가</small>}
            </label>)}
        </div>
      </fieldset>
      {attendees.length < 2 && <p className="venture-muted">진행자 외에 서로 다른 전문성을 지닌 팀원 두 명 이상을 선택해 주세요.</p>}
      {error && <p className="notes-error" role="alert">{error}</p>}
      <footer className="venture-footer">
        {lastMeeting && <button type="button" className="button subtle" onClick={() => onView(lastMeeting.id)}>최근 회의 보기</button>}
        <button type="submit" className="button primary" disabled={!ready}><Play size={14}/>{pending ? '회의 준비 중' : '회의 시작'}</button>
      </footer>
    </form>
  </VentureDialog>;
}

const signalLabel: Record<VentureSignal['strength'], string> = {
  corroborated: '뒷받침 출처 2곳 이상 열람',
  single: '뒷받침 출처 1곳 열람',
  exploratory: '탐색 단서 · 원문 열람 기록 부족',
};
const statusLabel: Record<VentureMeeting['status'], string> = {
  running: '진행 중', stopping: '중지 중', completed: '회의 완료', stopped: '회의 중단', failed: '회의 종료 · 오류',
};
const assignmentLabel = {waiting: '대기', running: '응답 중', completed: '응답 완료', failed: '실패', stopped: '중단'};

function personName(meeting: VentureMeeting, memberId: string) {
  const person = meeting.members.find(item => item.id === memberId);
  return person ? `${person.name} · ${person.role}` : '참여 팀원';
}

function SignalEvidence({signal}: {signal: VentureSignal}) {
  return <>
    <p className="venture-evidence-label">{signalLabel[signal.strength]}</p>
    <p><strong>관찰</strong> {signal.observation}</p>
    <p><strong>대상 시장</strong> {signal.market}</p>
    <p><strong>해석</strong> {signal.inference}</p>
    <p><strong>한계·반례</strong> {signal.limitation}</p>
    {!!signal.sources.length && <ul className="venture-sources">
      {signal.sources.map((source, index) => <li key={`${source.url}-${index}`}>
        <a href={source.url} target="_blank" rel="noreferrer">{source.title}</a>
        <small>{source.publisher} · {source.date} · {source.side === 'support' ? '뒷받침' : '반대 근거'} · {source.opened ? '원문 열람 기록 있음' : '원문 열람 기록 없음'}</small>
        <p>{source.evidence}</p>
      </li>)}
    </ul>}
  </>;
}

function IdeaCard({idea, meeting}: {idea: VentureIdea; meeting: VentureMeeting}) {
  const signal = meeting.signals.find(entry => entry.id === idea.signalId);
  return <article className="venture-idea" aria-label={idea.title}>
    <h3>{idea.title}</h3>
    <p>{idea.summary}</p>
    <dl>
      <div><dt>구매자</dt><dd>{idea.buyer}</dd></div>
      <div><dt>살 이유</dt><dd>{idea.reason}</dd></div>
      <div><dt>기존 대안</dt><dd>{idea.alternative}</dd></div>
      <div><dt>아이디어의 가정</dt><dd>{idea.assumption}</dd></div>
    </dl>
    <details><summary>시장 근거와 분야별 기여</summary>
      {signal && <SignalEvidence signal={signal}/>}
      {idea.contributions.map(item => <p key={item.memberId}><strong>{personName(meeting, item.memberId)}</strong> {item.change}</p>)}
    </details>
  </article>;
}

export function VentureRun({meeting, onClose, onCabinet}: {
  meeting: VentureMeeting; onClose(): void; onCabinet(): void;
}) {
  const [error, setError] = useState('');
  const active = isActiveVenture(meeting);
  const phaseIndex = venturePhases.indexOf(meeting.phase);
  return <VentureDialog title={VENTURE_NAME} subtitle={meeting.topic} onClose={onClose}>
    <div className="venture-body">
      <p role="status" className="venture-status"><strong>{statusLabel[meeting.status]}</strong> · {meeting.facilitator.name} 진행 · 참석 팀원 {meeting.members.length}명</p>
      <ol className="venture-steps" aria-label="회의 단계">
        {venturePhases.map((phase, index) => <li key={phase} aria-current={index === phaseIndex ? 'step' : undefined}
          className={index < phaseIndex || meeting.status === 'completed' ? 'done' : ''}>{venturePhaseLabel[phase]}</li>)}
      </ol>
      {meeting.notice && <p className={meeting.status === 'failed' ? 'notes-error' : 'venture-muted'}>{meeting.notice}</p>}
      {error && <p className="notes-error" role="alert">{error}</p>}
      {!!meeting.cards.length && <div className="venture-cards">{meeting.cards.map(idea => <IdeaCard key={idea.id} idea={idea} meeting={meeting}/>)}</div>}
      {!!meeting.signals.length && <details className="venture-audit">
        <summary>시장 신호 {meeting.signals.length}개</summary>
        {meeting.signals.map(signal => <section key={signal.id}><h3>{personName(meeting, signal.memberId)}</h3><SignalEvidence signal={signal}/></section>)}
      </details>}
      {!!meeting.assignments.length && <details className="venture-audit">
        <summary>진행자 지시 {meeting.assignments.length}건</summary>
        {meeting.assignments.map(item => <section key={item.id}>
          <h3>{personName(meeting, item.memberId)} · {assignmentLabel[item.status]}</h3>
          <p>{item.instruction}</p>{item.detail && <small>{item.detail}</small>}
        </section>)}
      </details>}
      <footer className="venture-footer">
        {meeting.status === 'completed' && <button type="button" className="button primary" onClick={onCabinet}><Archive size={15}/>아이디어 캐비닛 열기</button>}
        {active && <button type="button" className="button" disabled={meeting.status === 'stopping'}
          onClick={() => void api.stopVenture(meeting.id).catch(error => setError(error.message))}><Square size={13}/>회의 중지</button>}
      </footer>
    </div>
  </VentureDialog>;
}

export function VentureCabinet({meetings, initialId, onClose}: {
  meetings: VentureMeeting[]; initialId?: string; onClose(): void;
}) {
  const completed = meetings.filter(meeting => meeting.status === 'completed' && meeting.cards.length).slice().reverse();
  const [selected, setSelected] = useState(initialId);
  const meeting = completed.find(item => item.id === selected) || completed[0];
  return <VentureDialog title={`${VENTURE_HQ} · 아이디어 캐비닛`} onClose={onClose}>
    {meeting ? <div className="venture-body venture-cabinet">
      <nav aria-label="보관된 신사업 발굴 회의">
        {completed.map(item => <button key={item.id} type="button" aria-pressed={meeting.id === item.id} onClick={() => setSelected(item.id)}>
          <strong>{item.topic}</strong><small>{new Date(item.finishedAt || item.startedAt).toLocaleString('ko-KR', {timeZone: 'Asia/Seoul'})} · 카드 {item.cards.length}개</small>
        </button>)}
      </nav>
      <div className="venture-cards"><h3>{meeting.topic}</h3>{meeting.cards.map(idea => <IdeaCard key={idea.id} idea={idea} meeting={meeting}/>)}</div>
    </div> : <div className="venture-body"><p className="venture-muted">아직 보관된 신사업 아이디어가 없습니다.</p></div>}
  </VentureDialog>;
}
