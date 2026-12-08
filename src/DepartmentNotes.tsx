import { StickyNote, Save, X, Check, LockKeyhole } from "lucide-react";
import { useState } from "react";
import type { Department, Member } from "./api";
import { Avatar } from "./OfficeScene";

export default function DepartmentNotes({
  department,
  erin,
  value,
  onChange,
  onSave,
  onClose,
}: {
  department: Department;
  erin?: Member;
  value: string;
  onChange: (value: string) => void;
  onSave: (id: string, text: string) => Promise<void>;
  onClose: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const dirty = value !== department.note.text;
  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError(undefined);
    try {
      await onSave(department.id, value);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <aside
      className="chat-panel notes-panel"
      aria-label={erin ? "Erin에게 남기는 메모" : `${department.name} 대표실 메모`}
    >
      <div className="chat-title">
        <div>
          <span className="eyebrow">ERIN · OFFICE NOTES</span>
          <h3>{erin ? "Erin에게 남기는 메모" : "대표실 메모"}</h3>
        </div>
        <button
          className="icon-button"
          aria-label="메모 닫기"
          onClick={onClose}
        >
          <X size={17} />
        </button>
      </div>
      <div className="chat-member">
        <Avatar appearance={erin?.appearance} color={erin?.color ?? department.owner.color} />
        <div>
          <strong>
            {erin?.name || department.owner.name}
            <span>{erin ? "Office 개발 담당" : "대표 · YOU"}</span>
          </strong>
          <small>{department.name}</small>
        </div>
      </div>
      <div className="notes-scope">
        <LockKeyhole size={12} />
        <span>{erin ? "모든 부서에서 공유하는 Erin 메모" : "이 부서에서만 보이는 메모"}</span>
      </div>
      <div className="notes-paper">
        <div className="notes-paper-heading">
          <StickyNote size={13} />
          <span>NOTES FOR ERIN</span>
        </div>
        <textarea
          aria-label="부서 전용 메모"
          value={value}
          maxLength={60000}
          placeholder="Office 앱에 관한 아이디어와 Erin에게 남길 내용을 적어두세요. 저장한 메모는 자동으로 업무 지시로 전송되지 않습니다."
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
              e.preventDefault();
              void save();
            }
          }}
        />
      </div>
      {error && (
        <p className="notes-error" role="status">
          {error}
        </p>
      )}
      <div className="notes-footer">
        <div>
          <span>
            {dirty
              ? "저장하지 않은 변경 사항"
              : department.note.updatedAt
                ? "저장되었습니다"
                : "아직 작성한 메모가 없습니다"}
          </span>
          <small>
            {department.note.updatedAt
              ? new Date(department.note.updatedAt).toLocaleString("ko-KR", {
                  timeZone: "Asia/Seoul",
                  month: "numeric",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                  hour12: false,
                })
              : "⌘S로 저장할 수 있어요"}
          </small>
        </div>
        <button
          className="button primary"
          disabled={saving || !dirty}
          onClick={() => void save()}
        >
          {saving ? (
            <span className="spinner" />
          ) : dirty ? (
            <Save size={13} />
          ) : (
            <Check size={13} />
          )}
          {saving ? "저장 중" : "저장"}
        </button>
      </div>
    </aside>
  );
}
