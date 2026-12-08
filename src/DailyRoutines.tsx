import { useState, type FormEvent } from "react";
import { journalLine } from "../electron/work-journal";
import { isRoutineTime, type DailyRoutine, type RoutineSettings } from "../electron/daily-routines";
import { api, type Member } from "./api";
import "./daily-routines.css";

const defaults: RoutineSettings = { time: "09:00", text: "", enabled: true };

export default function DailyRoutines({ member }: { member: Member }) {
  const [editingId, setEditingId] = useState<string>();
  const [draft, setDraft] = useState(defaults);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const routines = [...(member.routines ?? [])].sort((a, b) => a.time.localeCompare(b.time));

  function edit(routine?: DailyRoutine) {
    setEditingId(routine?.id);
    setDraft(routine ?? defaults);
    setError("");
    setConfirmDelete(false);
  }

  async function update(action: () => Promise<unknown>) {
    setSaving(true);
    setError("");
    try {
      await action();
      edit();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void update(() => api.saveRoutine(member.id, draft, editingId));
  }

  return <div className="daily-routines">
    <p>한국 시간 기준입니다. 예약 시각이 지났으면 당일 중 가능한 시간에 실행합니다.</p>
    <form onSubmit={submit}>
      <h3>{editingId ? "루틴 수정" : "새 루틴"}</h3>
      <div className="routine-form-options">
        <label>실행 시각<input type="time" required value={draft.time} onChange={event => setDraft({ ...draft, time: event.target.value })} /></label>
        <label className="routine-enabled"><input type="checkbox" checked={draft.enabled} onChange={event => setDraft({ ...draft, enabled: event.target.checked })} />자동 실행</label>
      </div>
      <label>루틴 업무 지시<textarea required maxLength={60000} rows={4} value={draft.text} onChange={event => setDraft({ ...draft, text: event.target.value })} /></label>
      {error && <p role="alert" className="routine-error">{error}</p>}
      {confirmDelete && <p role="status">이 루틴의 자동 실행 설정을 삭제할까요?</p>}
      <div className="routine-form-actions">
        {editingId && <>
          <button type="button" className="button" disabled={saving} onClick={() => edit()}>새 루틴</button>
          {confirmDelete
            ? <button type="button" className="button danger-text" disabled={saving} onClick={() => void update(() => api.deleteRoutine(member.id, editingId))}>삭제 확인</button>
            : <button type="button" className="button danger-text" disabled={saving} onClick={() => setConfirmDelete(true)}>루틴 삭제</button>}
        </>}
        <button type="submit" className="button primary" disabled={saving || !draft.text.trim() || !isRoutineTime(draft.time)}>루틴 저장</button>
      </div>
    </form>
    {!!routines.length && <ul className="routine-list" aria-label="설정된 루틴">
      {routines.map(routine => <li key={routine.id}>
        <div>
          <strong>매일 {routine.time}</strong>
          {!routine.enabled && <small> · 일시 정지</small>}
          <span title={routine.text}>{journalLine(routine.text, 100)}</span>
          {routine.lastRunDay && <small>최근 자동 시작 {routine.lastRunDay}</small>}
        </div>
        <button type="button" className="button" aria-pressed={routine.id === editingId} disabled={saving} onClick={() => edit(routine)}>수정</button>
      </li>)}
    </ul>}
  </div>;
}
