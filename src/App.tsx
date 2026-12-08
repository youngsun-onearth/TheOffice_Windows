import { useConversation } from "./conversation";
import Workspace, { WorkspaceWindow, WorkspaceControls, WindowMoveHandle } from "./Workspace";
import { CHAT_TEXT_DEFAULT } from "../electron/workspace-layout";
import { departmentWorkCounts } from "../electron/work-results";
import { officeBuildingFloors } from "../electron/office-floors";
import OfficeBuilding from "./OfficeBuilding";
import UserQuestions from "./UserQuestions";
import Attachments from "./Attachments";
import type { Attachment } from "./api";
import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Plus,
  Paperclip,
  Building2,
  Folder,
  FolderOpen,
  Users,
  ArrowUpRight,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Check,
  X,
  Settings2,
  FileText,
  Clock3,
  CircleHelp,
  Radio,
  Sparkles,
  BrainCircuit,
  Pencil,
  Minus,
  Maximize2,
  ArrowLeft,
  Terminal,
  Square,
  Copy,
  RefreshCw,
  LogOut,
  Activity,
  LayoutGrid,
  CheckCheck,
  AlertCircle,
  BookOpen,
  Shield,
  Coins,
  Crown,
  StickyNote,
  BriefcaseBusiness,
  Trash2,
  History,
  Coffee,
  PanelsTopLeft,
} from "lucide-react";
import OfficeMarkdown from "./OfficeMarkdown";
import DailyRoutines from "./DailyRoutines";
import {
  api,
  type Snapshot,
  type Member,
  type Department,
  type Message,
  type AccessLevel,
  type Position,
  type Appearance,
  type Handoff,
} from "./api";
import OfficeScene, { Avatar, statusLabels } from "./OfficeScene";
import { accessOptions, accessDescription } from "./access";
import WeeklyCapital, { useBudgetClock } from "./WeeklyCapital";
import { budgetView, percent } from "./budget";
import CharacterPicker from "./CharacterPicker";
import { randomAppearance } from "../electron/appearance";
import TeamWork from "./TeamWork";
import RoleProfiles from "./RoleProfiles";
import type { RoleProfile } from "./api";
import DepartmentTodo from "./DepartmentTodo";
import DepartmentGuidelines from './DepartmentGuidelines';
import DepartmentNotes from "./DepartmentNotes";
import WorkProgress, { useWorkClock } from "./WorkProgress";
import { workHealth, workElapsed } from "../electron/progress";
import WorkJournal from "./WorkJournal";
import TeamJournal from './TeamJournal';
import MemberWorkHistory from './MemberWorkHistory';
import ResizableChat from "./ResizableChat";
import ResizablePrompt from './ResizablePrompt';
import {availableForMeeting,dismissMeeting,meetingOwner,summonMeeting,type Meeting,type MeetingVenue} from '../electron/meetings';
import type {Point} from '../electron/layout';
import CompanyLounge from './CompanyLounge';
import type { LoungeCompletion } from '../electron/types';
import SharedNote from './SharedNote';
import DeskBlockEditor from './DeskBlockEditor';
import type {DeskBlockId} from '../electron/desk-blocks';
import { positionLabel } from "../electron/positions";
import ReasoningSelect from "./ReasoningSelect";
import { resolveReasoning } from "../electron/reasoning";
import {VentureCabinet, VentureRun, VentureSetup} from './VentureMeeting';
import {isActiveVenture, VENTURE_HQ, VENTURE_NAME} from '../electron/venture-types';

const busy = (m: Member) =>
  !!m.externalSession || !!m.ventureMeetingId || !!m.journey || !["idle", "error"].includes(m.status);
const handoffOf = (m: Member) => m.handoff || m.previousHandoff;
function useHandoffText(memberId?: string, handoff?: Handoff) {
  const key = memberId && handoff && JSON.stringify([memberId, handoff.path, handoff.at]);
  const [loaded, setLoaded] = useState<{ key: string; text: string }>();
  useEffect(() => {
    if (!key || !memberId) return;
    let live = true;
    void api.readHandoff(memberId).then(document => {
      if (live) setLoaded({ key, text: document.text });
    }).catch((error: Error) => {
      if (live) setLoaded({ key, text: error.message });
    });
    return () => { live = false; };
  }, [key, memberId]);
  return key ? (loaded?.key === key ? loaded.text : undefined) : handoff?.text;
}
const time = (at: number) =>
  new Date(at).toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
function Logo({ small = false }: { small?: boolean }) {
  return (
    <span className={`logo-pixel ${small ? "small" : ""}`}>
      <i />
      <i />
      <i />
      <i />
      <i />
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}
function Modal({
  title,
  eyebrow,
  children,
  onClose,
  wide = false,
  className,
}: {
  title: string;
  eyebrow?: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement;
    (
      ref.current?.querySelector<HTMLElement>("input,select,textarea") ||
      ref.current?.querySelector<HTMLElement>("button")
    )?.focus();
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
      if (event.key === "Tab") {
        const elements = Array.from(
          ref.current?.querySelectorAll<HTMLElement>(
            "button:not(:disabled),input,textarea,select,a[href]",
          ) || [],
        );
        if (!elements.length) return;
        const first = elements[0],
          last = elements[elements.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("keydown", escape);
      prev?.focus();
    };
  }, []);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`modal${wide ? " wide" : ""}${className ? ` ${className}` : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={ref}
      >
        <div className="modal-title">
          <div>
            {eyebrow && <span className="eyebrow">{eyebrow}</span>}
            <h2>{title}</h2>
          </div>
          <button className="icon-button" aria-label="닫기" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

const MessageView = memo(function MessageView({ message, jumpTarget, baseDirectory }: {
  message: Message; jumpTarget?: boolean; baseDirectory?: string;
}) {
  if (message.role === "system")
    return (
      <div className="system-message">
        <Sparkles size={12} />
        <span>{message.text}</span>
      </div>
    );
  if (message.role === "tool")
    return (
      <details className={`tool-message ${message.running ? "running" : ""}`}>
        <summary>
          <Terminal size={13} />
          <span>
            {message.kind === "fileChange"
              ? "파일 변경"
              : message.kind === "plan"
                ? "작업 계획"
                : message.kind === "mcpToolCall"
                  ? "도구 호출"
                  : "명령 실행"}
          </span>
          {message.running ? <i className="spinner" /> : <Check size={12} />}
          <ChevronDown size={12} />
        </summary>
        <pre>{message.text}</pre>
      </details>
    );
  return (
    <div className={`message ${message.role} ${message.phase || ""}${jumpTarget ? ' message-jump-target' : ''}`} tabIndex={jumpTarget ? -1 : undefined}>
      <div className="message-meta">
        <span>
          {message.kind === "routine" ? "자동 루틴" : message.role === "user" ? "나" : "Codex"}
          {message.kind === "handoff"
            ? " · 인수인계"
            : message.kind === "onboarding"
              ? " · 온보딩"
              : ""}
          {message.phase === "commentary" ? " · 진행 상황" : message.phase === "partial_answer" ? " · 답변 작성 중" : message.phase === "final_answer" ? " · 답변" : ""}
        </span>
        <time>{time(message.at)}</time>
        <button
          className="copy-message"
          title="내용 복사"
          onClick={() => void navigator.clipboard.writeText(message.text)}
        >
          <Copy size={11} />
        </button>
      </div>
      {!!message.attachments?.length && <Attachments files={message.attachments}/> }
      <div className="markdown">
        <OfficeMarkdown baseDirectory={message.projectPath ?? baseDirectory}>
          {message.text || (message.running ? "생각하고 있어요…" : "")}
        </OfficeMarkdown>
        {message.running && <i className="stream-cursor" />}
      </div>
    </div>
  );
});

export default function App() {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const workNow = useWorkClock(!!snapshot?.state.members.some(member => member.progress));
  const [sharedNoteOpen,setSharedNoteOpen]=useState(false);
  const [deskBlockEditor,setDeskBlockEditor]=useState<{departmentId:string;blockId?:DeskBlockId}>();
  const [questionsOpen,setQuestionsOpen]=useState(false);
  const waitingQuestionId=snapshot?.questions?.find(q=>q.status==='waiting')?.id;
  useEffect(()=>{if(waitingQuestionId)setQuestionsOpen(true);},[waitingQuestionId]);
  const [teamDepartmentId,setTeamDepartmentId] = useState<string>();
  const [todoDepartmentId, setTodoDepartmentId] = useState<string>();
  const [guidelinesDepartmentId,setGuidelinesDepartmentId] = useState<string>();
  const [accountantGuidelinesOpen,setAccountantGuidelinesOpen]=useState(false);
  const [historyMemberId,setHistoryMemberId]=useState<string>();
  const [journalOpen, setJournalOpen] = useState(false);
  const [teamJournalDepartmentId,setTeamJournalDepartmentId] = useState<string>();
  const [departmentId, setDepartmentId] = useState<string>();
  const [selectedId, setSelectedId] = useState<string>();
  const [conversationJump, setConversationJump] = useState<{ memberId: string; messageId?: string | null }>();
  const [erinMemoOpen, setErinMemoOpen] = useState(false);
  const [erinNoteDraft, setErinNoteDraft] = useState<string>();
  const [memoDepartmentId, setMemoDepartmentId] = useState<string>();
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [queueEdit, setQueueEdit] = useState<{memberId:string;id:string;text:string}>();
  const [routineMemberId, setRoutineMemberId] = useState<string>();
  const [tab, setTab] = useState<"office" | "members" | "handoffs" | "lounge" | "building">("office");
  const [modal, setModal] = useState<
    | "department"
    | "editDepartment"
    | "hire"
    | "settings"
    | "help"
    | "usage"
    | "character"
    | undefined
  >();
  const [documentMemberId, setDocumentMemberId] = useState<string>();
  const [confirmHandoffDelete, setConfirmHandoffDelete] = useState(false);
  const [toast, setToast] = useState<string>();
  const [zoom, setZoom] = useState(100);
  const [fitWindowsRequest,setFitWindowsRequest]=useState(0);
  const [sideFocus, setSideFocus] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [draftAttachments,setDraftAttachments]=useState<Record<string,Attachment[]>>({});
  const [attaching,setAttaching]=useState(false);
  const [sendingMembers,setSendingMembers]=useState<string[]>([]);
  const sendingRequests=useRef(new Set<string>());
  const attachmentInputRef=useRef<HTMLInputElement>(null);
  const uploadBusy=useRef(false);
  const [formBusy, setFormBusy] = useState(false);
  const [name, setName] = useState("");
  const [folder, setFolder] = useState("");
  const [profiles,setProfiles] = useState<RoleProfile[]>([]);
  const [roleProfileId,setRoleProfileId] = useState<string>();
  const [profileEditor,setProfileEditor] = useState<{id?:string}>();
  const [managerRoleDraft, setManagerRoleDraft] = useState<{ memberId: string; role: string; profileId?: string }>();
  const [role, setRole] = useState("풀스택 개발자");
  const [model, setModel] = useState("");
  const [reasoningEffort, setReasoningEffort] = useState<string>();
  const [access, setAccess] = useState<AccessLevel>("project");
  const [position, setPosition] = useState<Position>("developer");
  const [hireSeat, setHireSeat] = useState<number>();
  const [hireHandoff, setHireHandoff] = useState<Handoff>();
  const [savedHireMemberId, setSavedHireMemberId] = useState<string>();
  const [appearance, setAppearance] = useState<Appearance>(() =>
    randomAppearance(),
  );
  const [budgetId, setBudgetId] = useState<string>();
  const budgetNow = useBudgetClock();
  const capital = budgetView(snapshot?.usage, budgetId, budgetNow);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const appliedJump = useRef<typeof conversationJump>(undefined);
  const priorSeat = useRef<{ departmentId: string; seat: number } | undefined>(
    undefined,
  );
  useEffect(() => {
    if (!api) {
      setToast(
        "Pixel Office 데스크톱 앱에서 실행해 주세요. npm run dev로 시작할 수 있습니다.",
      );
      return;
    }
    let live = true, receivedView = false;
    let latestUsage: Snapshot['usage'] | undefined;
    const pendingProgress = new Map<string, Member['progress']>();
    function applyProgress(current: Snapshot, updates: ReadonlyMap<string, Member['progress']>) {
      return {
        ...current,
        state: {
          ...current.state,
          members: current.state.members.map(member => updates.has(member.id)
            ? { ...member, progress: updates.get(member.id) }
            : member),
        },
      };
    }
    const off = api.subscribe(value => {
      if (!live) return;
      receivedView = true;
      pendingProgress.clear();
      setSnapshot(value);
    });
    const offUsage = api.subscribeUsage(usage => {
      latestUsage = usage;
      if (live) setSnapshot(current => current && { ...current, usage });
    });
    const offProgress = api.subscribeProgress(progress => {
      if (!live) return;
      const updates = new Map(progress.map(item => [item.id, item.progress]));
      if (!receivedView) for (const [id, value] of updates) pendingProgress.set(id, value);
      setSnapshot(current => current && applyProgress(current, updates));
    });
    void api.view().then(value => {
      if (!live || receivedView) return;
      receivedView = true;
      if (latestUsage) value = { ...value, usage: latestUsage };
      setSnapshot(pendingProgress.size ? applyProgress(value, pendingProgress) : value);
      pendingProgress.clear();
    }).catch(e => { if (live) setToast(e.message); });
    return () => {
      live = false;
      off();
      offUsage();
      offProgress();
    };
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(undefined), 5500);
    return () => clearTimeout(t);
  }, [toast]);
  const state = snapshot?.state;
  const chatTextSize = state?.chatTextSize ?? CHAT_TEXT_DEFAULT;
  const connection = snapshot?.connection;
  const departments = state?.departments || [];
  const department =
    departments.find((d) => d.id === departmentId) || departments[0];
  const membersInOffice = (id?: string) => (state?.members || []).filter(
    member => member.departmentId === id || member.companion || member.position === 'accountant',
  );
  const members = membersInOffice(department?.id);
  const floors = officeBuildingFloors(departments);
  const departmentFloor = department && floors.find(floor => floor.department?.id === department.id);
  const countsByDepartment = new Map(departments.map(item => [item.id, departmentWorkCounts(membersInOffice(item.id))]));
  const showWorkspace = tab !== 'lounge' && tab !== 'building';
  const [ordinaryMeeting,setMeeting]=useState<Meeting>();
  const [ventureScene,setVentureScene]=useState<Meeting>();
  const [ventureSetup,setVentureSetup]=useState<string>();
  const [ventureRunId,setVentureRunId]=useState<string>();
  const [ventureCabinet,setVentureCabinet]=useState<{initialId?:string}>();
  const ventures=state?.ventureMeetings || [];
  const activeVenture=ventures.find(isActiveVenture);
  const selectedVenture=ventures.find(item=>item.id===ventureRunId);
  const headquarters=floors.at(-1)?.department;
  const meeting=ventureScene || ordinaryMeeting;
  useEffect(()=>{
    if(!snapshot)return;
    setMeeting(current=>{
      if(!current)return current;
      const available=new Set(availableForMeeting(snapshot,sendingMembers).map(m=>m.id));
      if(current.venue==='focus'&&!snapshot.state.departments.some(d=>d.id===current.departmentId))return undefined;
      const attendees=current.attendees.filter(a=>a.id===meetingOwner||available.has(a.id));
      return attendees.length===current.attendees.length?current:{...current,attendees};
    });
  },[snapshot,sendingMembers]);
  useEffect(()=>{
    if(ordinaryMeeting?.endedAt===undefined)return;
    const timer=setTimeout(()=>setMeeting(undefined),Math.max(0,ordinaryMeeting.endedAt+ordinaryMeeting.duration-Date.now()));
    return ()=>clearTimeout(timer);
  },[ordinaryMeeting]);
  useEffect(()=>{
    setVentureScene(current=>{
      if(!activeVenture || !snapshot) return current && current.endedAt===undefined ? dismissMeeting(current) : current;
      if(current?.ventureId===activeVenture.id)return current;
      const room=snapshot.state.departments.find(item=>item.id===activeVenture.departmentId);
      const memberIds=[activeVenture.facilitator.id,...activeVenture.members.map(person=>person.id)];
      return summonMeeting(snapshot,memberIds.length>13?'company':'focus',room,room?.owner.location,[],new Map(),{id:activeVenture.id,memberIds});
    });
  },[snapshot,activeVenture]);
  useEffect(()=>{
    if(ventureScene?.endedAt===undefined)return;
    const timer=setTimeout(()=>setVentureScene(current=>current===ventureScene?undefined:current),
      Math.max(0,ventureScene.endedAt+ventureScene.duration-Date.now()));
    return ()=>clearTimeout(timer);
  },[ventureScene]);
  const toggleMeeting=(venue:MeetingVenue,origin?:Point,origins?:ReadonlyMap<string,Point>)=>{
    if(activeVenture){setVentureRunId(activeVenture.id);return;}
    if(meeting?.ventureId){setVentureRunId(meeting.ventureId);return;}
    if(meeting){if(meeting.endedAt===undefined)setMeeting(dismissMeeting(meeting));return;}
    if(snapshot)setMeeting(summonMeeting(snapshot,venue,department,origin,sendingMembers,origins));
  };
  const developers = members.filter((m) => m.position === "developer");
  const manager = members.find((m) => m.position === "manager");
  const accountant = members.find((m) => m.position === "accountant");
  const allMembers = [...(state?.members || []), ...(state?.archives || [])];
  const documentMember = allMembers.find(m => m.id === documentMemberId);
  const documentHandoff = documentMember && handoffOf(documentMember);
  const documentText = useHandoffText(documentMember?.id, documentHandoff);
  const hireDocumentText = useHandoffText(hireHandoff ? savedHireMemberId : undefined, hireHandoff);
  const documentBusy = !!documentHandoff && (state?.members || []).some(m =>
    [m.handoff?.path, m.previousHandoff?.path].includes(documentHandoff.path) && busy(m));
  const openHandoffDocument = (m: Member) => {
    setDocumentMemberId(m.id);
    setConfirmHandoffDelete(false);
  };
  const selected = allMembers.find((m) => m.id === selectedId);
  const routineMember = state?.members.find(m => m.id === routineMemberId);
  const { messages: selectedMessages, ready: conversationReady } = useConversation(selected?.id);
  const selectedJump = showWorkspace && conversationJump?.memberId === selected?.id ? conversationJump : undefined;
  const jumpMessageId = selectedJump?.messageId;
  const chatProject = selected?.companion || selected?.position === "accountant"
    ? state?.officeProject
    : state?.departments.find(d => d.id === selected?.departmentId)?.projectPath;
  const transcript = useMemo(() => selectedMessages.map(message => (
    <MessageView key={message.id} message={message} jumpTarget={message.id === jumpMessageId} baseDirectory={chatProject} />
  )), [selectedMessages, jumpMessageId, chatProject]);
  const sending = !!selected && sendingMembers.includes(selected.id);
  const archived = !!selected?.archivedAt;
  useEffect(() => {
    if (!selectedId) return;
    const active = state?.members.find((m) => m.id === selectedId);
    if (active)
      priorSeat.current = {
        departmentId: active.departmentId,
        seat: active.seat,
      };
    else if (
      state?.archives.some((m) => m.id === selectedId) &&
      priorSeat.current
    ) {
      const next = state.members.find(
        (m) =>
          m.departmentId === priorSeat.current!.departmentId &&
          m.seat === priorSeat.current!.seat,
      );
      if (
        next &&
        state.archives.find((m) => m.id === selectedId)?.archivedAt &&
        selected?.status === "vacation"
      )
        setSelectedId(next.id);
    }
  }, [state?.members, selectedId]);
  useEffect(() => {
    stickToBottom.current = true;
  }, [selectedId, showWorkspace]);
  useLayoutEffect(() => {
    if (!selectedJump || !conversationReady || appliedJump.current === selectedJump) return;
    const frame = requestAnimationFrame(() => {
      const scroll = scrollRef.current;
      if (!scroll) return;
      appliedJump.current = selectedJump;
      const target = scroll.querySelector<HTMLElement>('.message-jump-target');
      if (target) {
        stickToBottom.current = false;
        scroll.scrollTop += target.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 10;
        target.querySelector('.message-meta')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        target.focus({ preventScroll: true });
      } else {
        scroll.closest('.workspace-side')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        scroll.scrollTop = scroll.scrollHeight;
        setToast('업무의 시작 위치를 찾을 수 없어 저장된 대화를 열었습니다.');
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedJump, conversationReady]);
  useEffect(() => {
    if (selectedJump && appliedJump.current !== selectedJump) return;
    if (stickToBottom.current && scrollRef.current)
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [selectedMessages.length, selectedMessages.at(-1)?.text, selectedId, selectedJump, showWorkspace, chatTextSize]);
  const perform = async <T,>(
    action: () => Promise<T>,
  ): Promise<T | undefined> => {
    try {
      return await action();
    } catch (e) {
      setToast((e as Error).message);
      return undefined;
    }
  };
  const openDepartment = (d: Department) => {
    setDepartmentId(d.id);
    setSelectedId(undefined);
    setMemoDepartmentId(undefined);
    setTab("office");
    setZoom(100);
    document.querySelector(".main-area")?.scrollTo(0, 0);
  };
  const openCommonPage = (page: 'building' | 'lounge') => {
    setTab(page);
    document.querySelector(".main-area")?.scrollTo(0, 0);
  };
  const showDepartment = (edit = false) => {
    setName(edit ? department?.name || "" : "");
    setFolder(edit ? department?.projectPath || "" : "");
    setModal(edit ? "editDepartment" : "department");
  };
  const showHire = (target: Position = "developer", seat?: number) => {
    if (!department) {
      showDepartment();
      return;
    }
    if (connection?.status !== "connected") {
      setToast("Codex 연결을 먼저 확인해 주세요.");
      setModal("settings");
      return;
    }
    if (target === "developer" && developers.length >= 11) {
      setToast("이 사무실은 만석입니다. 새 부서를 열어 주세요.");
      return;
    }
    if (target !== "developer" && members.some((m) => m.position === target)) {
      setToast(`이미 ${positionLabel[target]}이 있습니다.`);
      return;
    }
    setAppearance(randomAppearance());
    setRoleProfileId(target === "developer" ? "fullstack" : undefined);
    void api.roleProfiles().then(setProfiles).catch(e=>setToast(e.message));
    setPosition(target);
    setHireSeat(seat);
    setHireHandoff(undefined);
    setName("");
    setRole(target === "manager" ? "" : target === "accountant" ? "경리 · 리셉션" : "풀스택 개발자");
    setAccess("project");
    const initialModel = connection.models.find((m) => m.isDefault) || connection.models[0];
    setModel(initialModel?.model || "");
    setReasoningEffort(resolveReasoning(initialModel));
    setModal("hire");
  };
  const submitForm = async (event: FormEvent) => {
    event.preventDefault();
    setFormBusy(true);
    try {
      if (modal === "department") {
        const d = await api.createDepartment(name, folder);
        setDepartmentId(d.id);
        setSelectedId(undefined);
        setTab("office");
      } else if (modal === "editDepartment" && department)
        await api.updateDepartment(department.id, name, folder);
      else if (modal === "hire" && department) {
        const m = await api.hire(
          department.id,
          name,
          role,
          model,
          access,
          position,
          appearance,
          hireHandoff?.path,
          reasoningEffort,
          hireSeat,
          roleProfileId,
        );
        setSelectedId(m.id);
        setMemoDepartmentId(undefined);
        setTab("office");
      }
      setModal(undefined);
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setFormBusy(false);
    }
  };
  const attachFiles = async (files:File[]) => {
    if (!selected || archived || uploadBusy.current || sending || !files.length) return;
    const memberId=selected.id,existing=draftAttachments[memberId] || [];
    if (existing.length+files.length>10) {setToast('한 지시에는 최대 10개까지 첨부할 수 있습니다.');return;}
    if (files.some(f=>f.size>25*1024*1024) || existing.reduce((sum,a)=>sum+a.size,0)+files.reduce((sum,f)=>sum+f.size,0)>100*1024*1024) {setToast('첨부파일은 개당 25MB, 합계 100MB까지 지원합니다.');return;}
    uploadBusy.current=true;setAttaching(true);
    try {
      const uploads=await Promise.all(files.map(async file=>({name:file.name,data:new Uint8Array(await file.arrayBuffer())})));
      const saved=await api.importAttachments(memberId,uploads);
      setDraftAttachments(prev=>({...prev,[memberId]:[...(prev[memberId] || []),...saved]}));
    } catch(e) {setToast((e as Error).message);}
    finally {uploadBusy.current=false;setAttaching(false);}
  };
  const send = async () => {
    if (!selected || archived || sendingRequests.current.has(selected.id) || uploadBusy.current) return;
    const memberId=selected.id,text=drafts[memberId] || '',attachments=draftAttachments[memberId] || [];
    if (!text.trim() && !attachments.length) return;
    sendingRequests.current.add(memberId);setSendingMembers([...sendingRequests.current]);
    try {
      if (busy(selected)) await api.queueMessage(memberId,text,undefined,attachments.map(a=>a.id));
      else await api.send(memberId,text,attachments.map(a=>a.id));
      setDrafts(prev=>({...prev,[memberId]:''}));
      setDraftAttachments(prev=>({...prev,[memberId]:[]}));
      stickToBottom.current=true;
    } catch(e) {setToast((e as Error).message);}
    finally {sendingRequests.current.delete(memberId);setSendingMembers([...sendingRequests.current]);}
  };
  const working = (state?.members || []).filter((m) =>
    ["working", "handoff", "onboarding"].includes(m.status),
  ).length;
  const selectMember = (id: string) => {
    setSideFocus(value => value + 1);
    setErinMemoOpen(false);
    setConversationJump(undefined);
    setSelectedId(id);
    setMemoDepartmentId(undefined);
  };
  const openCompletedConversation = (item: LoungeCompletion) => {
    const member = allMembers.find(member => member.id === item.memberId);
    if (!member) return;
    const room = departments.find(department => department.id === item.departmentId)
      ?? departments.find(department => department.id === member.departmentId);
    if (room) openDepartment(room);
    else setTab('office');
    priorSeat.current = undefined;
    selectMember(member.id);
    setConversationJump({ memberId: member.id, messageId: item.messageId });
  };
  const openErinNote = () => { setSideFocus(value => value + 1); setErinMemoOpen(true); setSelectedId(undefined); setMemoDepartmentId(undefined); };
  const openOwner = () => {
    setSideFocus(value => value + 1);
    setErinMemoOpen(false);
    if (!department) {
      showDepartment();
      return;
    }
    setSelectedId(undefined);
    setMemoDepartmentId(department.id);
  };
  const selectedApprovals =
    snapshot?.approvals.filter((a) => a.memberId === selectedId) || [];
  const handoffs = allMembers.filter(
    (m) => (m.departmentId === department?.id || m.companion) && handoffOf(m),
  ).sort((a,b) => (handoffOf(b)?.at || 0)-(handoffOf(a)?.at || 0))
    .filter((m, i, all) => all.findIndex(x => handoffOf(x)?.path === handoffOf(m)?.path) === i);
  const activities =
    state?.activities
      .filter((a) => !department || a.departmentId === department.id)
      .slice(0, 3) || [];

  return (
    <div className={api.platform === "win32" ? "app-shell windows-shell" : "app-shell"}>
      <header className="titlebar">
        <div className="window-title">
          <Logo small />
          <span>Pixel Office</span>
          <span className="titlebar-divider" />
          <span className="muted">나의 개발 사무실</span>
        </div>
        <div className="titlebar-actions">
          {showWorkspace&&<button className="fit-windows-button" onClick={()=>setFitWindowsRequest(value=>value+1)} title="현재 앱 창 크기에 맞춰 사무실·대화·메모 창의 위치와 크기를 정리합니다." aria-label="창 자동 정리"><PanelsTopLeft size={14}/><span>창 자동 정리</span></button>}
        <div className="local-label">
          <span />
          LOCAL WORKSPACE
        </div>
        </div>
      </header>
      <div className="app-body">
        <aside className="sidebar">
          <div className="brand">
            <Logo />
            <div>
              <strong>
                the office<span>·</span>
              </strong>
              <small>PIXEL DEVELOPMENT BRANCH</small>
            </div>
          </div>
          <div className="workspace-card">
            <div className="workspace-icon">
              <Building2 size={18} />
            </div>
            <div>
              <strong>나의 개발 사무실</strong>
              <small>개인 워크스페이스</small>
            </div>
            <span className="workspace-badge">LOCAL</span>
          </div>
          <div className="nav-section">
            <span className="nav-heading">WORKSPACE</span>
            <button className={`nav-item ${tab === 'building' ? 'active' : ''}`} aria-current={tab === 'building' ? 'page' : undefined} onClick={() => openCommonPage('building')}>
              <Building2 size={17}/>건물 전체
            </button>
            <button
              className={`nav-item ${tab==='office'||tab==='members'?'active':''}`}
              onClick={() => {
                setTab("office");
                setSelectedId(undefined);
              }}
            >
              <LayoutGrid size={17} />
              사무실<span className="nav-count">{departments.length}</span>
            </button>
            <button className={`nav-item ${tab==='lounge'?'active':''}`} onClick={()=>openCommonPage('lounge')}><Coffee size={17}/>회사 라운지</button>
            <button className="nav-item shared-note-nav" onClick={()=>setSharedNoteOpen(true)} aria-label="통합 메모 열기"><StickyNote size={14}/>통합 메모{state?.sharedNote?.text&&<i/>}</button>
            <button className={`nav-item ${tab==='handoffs'?'active':''}`} onClick={() => setTab("handoffs")}>
              <BookOpen size={17} />
              인수인계 보관함
              <span className="nav-count plain">
                {new Set(allMembers.map(m => handoffOf(m)?.path).filter(Boolean)).size}
              </span>
            </button>
          </div>
          <div className="department-nav">
            <div className="nav-heading-row">
              <span className="nav-heading">DEPARTMENTS</span>
              <button
                className="icon-button"
                aria-label="부서 추가"
                onClick={() => showDepartment()}
              >
                <Plus size={15} />
              </button>
            </div>
            {departments.length === 0 ? (
              <div className="no-departments">
                <span className="empty-tree">└</span> 아직 부서가 없어요
              </div>
            ) : (
              departments.map((d) => {
                const counts = countsByDepartment.get(d.id)!;
                return (
                <button
                  key={d.id}
                  className={`department-item ${showWorkspace&&department?.id === d.id ? "selected" : ""}`}
                  onClick={() => openDepartment(d)}
                >
                  <span
                    className="department-dot"
                    style={{ background: d.color }}
                  />
                  <span>{d.name}</span>
                  <small>
                    {
                      state?.members.filter((m) => m.departmentId === d.id)
                        .length
                    }
                  </small>
                  <span className="department-work-counts" aria-label={`진행 중 ${counts.running}명, 완료 미확인 ${counts.completed}명, 확인 필요 ${counts.attention}명`} title="공용 에린·경리 포함. 완료와 확인 필요는 미확인 결과가 있는 인원이며 진행 중 인원과 겹칠 수 있습니다.">
                    <span className="running">진행 중 {counts.running}</span>
                    <span className="completed">완료 {counts.completed}</span>
                    <span className="attention">확인 필요 {counts.attention}</span>
                  </span>
                </button>
                );
              })
            )}
            <button className="add-department" onClick={() => showDepartment()}>
              <Plus size={14} />새 부서 만들기
            </button>
          </div>
          <div className="sidebar-spacer" />
          {activeVenture && <button className="nav-item" onClick={()=>setVentureRunId(activeVenture.id)}>
            <Sparkles size={16}/>{VENTURE_NAME} 진행 보기
          </button>}
          {!headquarters && <button className="nav-item" onClick={()=>setVentureCabinet({})}>
            <BriefcaseBusiness size={16}/>{VENTURE_HQ} 캐비닛
          </button>}
          <WeeklyCapital
            usage={snapshot?.usage}
            bucketId={budgetId}
            onBucket={setBudgetId}
            onRefresh={() => void perform(() => api.refreshUsage())}
            onDetails={() => setModal("usage")}
          />
          <div className="sidebar-footer">
            <button onClick={() => setModal("help")}>
              <CircleHelp size={16} />
              사용 가이드
            </button>
            <button onClick={() => setModal("settings")}>
              <Settings2 size={16} />
              연결 및 설정
            </button>
          </div>
          <button
            className="connection-card"
            onClick={() => setModal("settings")}
          >
            <span
              className={`connection-dot ${connection?.status || "connecting"}`}
            />
            <div>
              <strong>
                {connection?.status === "connected"
                  ? "Codex 연결됨"
                  : connection?.status === "error"
                    ? "연결 확인 필요"
                    : "Codex 연결 중"}
              </strong>
              <small>
                {connection?.status === "connected"
                  ? "모든 준비가 끝났어요"
                  : "연결 설정 열기"}
              </small>
            </div>
            <ChevronRight size={14} />
          </button>
        </aside>
        {!!snapshot?.questions?.length && <button className="owner-question-alert" onClick={()=>setQuestionsOpen(true)}>대표 확인 {snapshot.questions.length}건</button>}
        {questionsOpen&&snapshot?.questions?.length? <UserQuestions questions={snapshot.questions} members={state?.members||[]} departments={departments} onClose={()=>setQuestionsOpen(false)} onVisit={id=>{const d=departments.find(d=>d.id===id);if(d)openDepartment(d);setQuestionsOpen(false);}}/>:null}
        {queueEdit && <div className="modal-backdrop"><form className="queue-edit-dialog" onSubmit={e=>{e.preventDefault();void perform(async()=>{await api.queueMessage(queueEdit.memberId,queueEdit.text,queueEdit.id);setQueueEdit(undefined);});}}><h3>예약 업무 수정</h3><textarea autoFocus aria-label="예약 업무 내용" value={queueEdit.text} onChange={e=>setQueueEdit({...queueEdit,text:e.target.value})}/><div><button type="button" onClick={()=>setQueueEdit(undefined)}>닫기</button><button type="submit" disabled={!queueEdit.text.trim()}>저장</button></div></form></div>}
        {routineMember && <Modal className="routine-modal" title={`${routineMember.name} · 매일 루틴`} onClose={() => setRoutineMemberId(undefined)}>
          <DailyRoutines key={routineMember.id} member={routineMember} />
        </Modal>}
        {department && teamDepartmentId === department.id && snapshot && <TeamWork department={department} manager={manager} runs={(state?.teamRuns||[]).filter(r=>r.departmentId===department.id)} usage={snapshot.usage} onClose={()=>setTeamDepartmentId(undefined)} />}
        {profileEditor && <RoleProfiles initialId={profileEditor.id} onClose={()=>{setProfileEditor(undefined);void api.roleProfiles().then(setProfiles).catch(e=>setToast(e.message));}} />}
        {department && todoDepartmentId === department.id && <DepartmentTodo key={department.id} department={department} manager={manager} onTeamWork={()=>{setTodoDepartmentId(undefined);setTeamDepartmentId(department.id);}} onClose={()=>setTodoDepartmentId(undefined)} />}
        {department && guidelinesDepartmentId === department.id && <DepartmentGuidelines key={department.id} department={department} onClose={()=>setGuidelinesDepartmentId(undefined)}/>}
        {accountantGuidelinesOpen&&<DepartmentGuidelines accountant onClose={()=>setAccountantGuidelinesOpen(false)}/>}
        {allMembers.find(m=>m.id===historyMemberId)&&<MemberWorkHistory key={historyMemberId} member={allMembers.find(m=>m.id===historyMemberId)!} messages={historyMemberId === selected?.id ? selectedMessages : undefined} runs={state?.teamRuns||[]} onClose={()=>setHistoryMemberId(undefined)}/>}
        {sharedNoteOpen&&<SharedNote note={state?.sharedNote} onClose={()=>setSharedNoteOpen(false)}/>}
        {department&&deskBlockEditor?.departmentId===department.id&&<DeskBlockEditor key={department.id} department={department} initialBlock={deskBlockEditor.blockId} onClose={()=>setDeskBlockEditor(undefined)}/>}
        {journalOpen && department && <WorkJournal key={department.id} department={department} members={allMembers.filter(m=>m.departmentId===department.id || m.companion || m.position==='accountant')} onClose={()=>setJournalOpen(false)} />}
        {department&&teamJournalDepartmentId===department.id&&<TeamJournal key={department.id} department={department} runs={state?.teamRuns||[]} onClose={()=>setTeamJournalDepartmentId(undefined)}/>}
        {snapshot&&ventureSetup&&<VentureSetup key={ventureSetup} snapshot={snapshot} departmentId={ventureSetup}
          lastMeeting={ventures.at(-1)} onClose={()=>setVentureSetup(undefined)}
          onView={id=>{setVentureSetup(undefined);setVentureRunId(id);}}
          onStarted={(id,count)=>{setVentureSetup(undefined);setVentureRunId(id);if(count>13)setTab('lounge');}}/>}
        {selectedVenture&&<VentureRun key={selectedVenture.id} meeting={selectedVenture} onClose={()=>setVentureRunId(undefined)}
          onCabinet={()=>{setVentureRunId(undefined);setVentureCabinet({initialId:selectedVenture.id});}}/>}
        {ventureCabinet&&<VentureCabinet meetings={ventures} initialId={ventureCabinet.initialId} onClose={()=>setVentureCabinet(undefined)}/>}
        <main className="main-area">
          {tab === 'building' && <OfficeBuilding floors={floors} members={state?.members || []} guard={state?.loungeGuard} onOpen={floor => {
            if (floor.department) openDepartment(floor.department);
            else if (floor.kind === 'lounge') openCommonPage('lounge');
            else if (floor.kind === 'venture') setVentureCabinet({});
          }}/>}
          {tab==='lounge'&&state&&<CompanyLounge meeting={meeting} onMeeting={()=>toggleMeeting('company')} state={state} onNote={()=>setSharedNoteOpen(true)} onOpenCompletion={openCompletedConversation}/>}
          {showWorkspace&&<Workspace layout={state?.workspaceLayout} fitRequest={fitWindowsRequest} sideFocus={sideFocus} sideKey={erinMemoOpen ? "erin-note" : memoDepartmentId || selected?.id}
            onChange={layout => void perform(() => api.setWorkspaceLayout(layout))}
            sideWidth={selected ? 480 : 300} sideSize={selected?.chatSize}>
            <WorkspaceWindow kind="office" label="사무실">
            <div className="office-column">
              <section className={`office-card ${tab === "office" ? "office-view" : ""}`}>
                <div className="office-toolbar" data-window-drag title="드래그로 사무실 창 이동">
                  <WindowMoveHandle kind="office" label="사무실 창"/>
                  <div className="view-tabs">
                    <button
                      className={tab === "office" ? "chosen" : ""}
                      onClick={() => setTab("office")}
                    >
                      <LayoutGrid size={14} />
                      사무실
                    </button>
                    <button
                      className={tab === "members" ? "chosen" : ""}
                      onClick={() => setTab("members")}
                    >
                      <Users size={14} />
                      팀원<span>{members.length}</span>
                    </button>
                    <button
                      className={tab === "handoffs" ? "chosen" : ""}
                      onClick={() => setTab("handoffs")}
                    >
                      <FileText size={14} />
                      인수인계
                    </button>
                  </div>
                  <WorkspaceControls/>
                  <button
                    className="button subtle"
                    title="부서 이름과 프로젝트 폴더 설정"
                    disabled={!department}
                    onClick={() => showDepartment(true)}
                  >
                    <Pencil size={13} />부서 설정
                  </button>
                </div>
                {tab === "office" && (
                  <>
                    <div className="floor-meta">
                      {departmentFloor && <span className="floor-chip">{departmentFloor.number}F</span>}
                      <span>{department?.name || "당신의 첫 번째 사무실"}</span>
                      <span className="floor-occupancy">
                        {developers.length} / 11 DESKS ·{" "}
                        {manager ? "팀장 재실" : "팀장 공석"}
                      </span>
                    </div>
                    <OfficeScene
                      key={department?.id || "empty"}
                      onCustomize={() => {
                        setAppearance(
                          department?.owner.appearance || {
                            gender: "male",
                            style: 0,
                          },
                        );
                        setModal("character");
                      }}
                      meeting={meeting}
                      onMeeting={(origin,origins)=>toggleMeeting('focus',origin,origins)}
                      onVenture={()=>{if(activeVenture)setVentureRunId(activeVenture.id);else if(department)setVentureSetup(department.id);}}
                      onVentureCabinet={department&&headquarters?.id===department.id?()=>setVentureCabinet({}):undefined}
                      members={members}
                      selected={selectedId}
                      onSelect={selectMember}
                      onReadResults={(id, resultIds) => {
                        selectMember(id);
                        void perform(() => api.acknowledgeWorkResults(id, resultIds));
                      }}
                      onHire={showHire}
                      onDismiss={(id) => {
                        void perform(() => api.dismiss(id));
                      }}
                      onVacation={(id) => {
                        void perform(() => api.takeVacation(id));
                      }}
                      departmentName={department?.name || "새 사무실"}
                      department={department}
                      onOwner={openOwner}
                      ownerQuestions={snapshot?.questions?.filter(q=>q.departmentId===department?.id).length||0}
                      onQuestions={()=>setQuestionsOpen(true)}
                      onErinNote={openErinNote}
                      onTodo={() => setTodoDepartmentId(department?.id)}
                      onGuidelines={() => setGuidelinesDepartmentId(department?.id)}
                      onAccountantGuidelines={()=>setAccountantGuidelinesOpen(true)}
                      onDeskBlocks={blockId=>{if(department)setDeskBlockEditor({departmentId:department.id,blockId});}}
                      onJournal={() => setJournalOpen(true)}
                      onTeamJournal={() => setTeamJournalDepartmentId(department?.id)}
                      zoom={zoom}
                    />
                    <div className="room-actions">
                      <button disabled={!department} onClick={()=>{if(department)setDeskBlockEditor({departmentId:department.id});}}><Pencil size={12}/>팀 이름 설정</button>
                      <button disabled={!department} onClick={()=>setTeamDepartmentId(department?.id)}><BriefcaseBusiness size={12}/>팀 업무·보고서</button>
                      <button onClick={()=>setProfileEditor({})}><Users size={12}/>역할·인재상</button>
                      <button
                        disabled={!department || !!manager}
                        onClick={() => showHire("manager")}
                      >
                        <BriefcaseBusiness size={12} />
                        {manager ? `팀장 ${manager.name}` : "팀장 영입"}
                      </button>
                      <button
                        disabled={!department || !!accountant}
                        onClick={() => showHire("accountant")}
                      >
                        <Users size={12} />
                        {accountant
                          ? `경리 ${accountant.name}`
                          : "ERIN 자리에 경리 영입"}
                      </button>
                      <button disabled={!department} onClick={openOwner}>
                        <StickyNote size={12} />
                        대표실 메모{department?.note.text && <i />}
                      </button>
                    </div>
                    <div className="scene-bottom">
                      <span>
                        <span className="legend-dot mint" />
                        지시 대기
                        <span className="legend-dot amber" />
                        업무 중<span className="legend-dot lilac" />
                        인수인계
                      </span>
                      <div className="zoom-control">
                        <button
                          aria-label="축소"
                          disabled={zoom <= 80}
                          onClick={() => setZoom((z) => Math.max(80, z - 10))}
                        >
                          <Minus size={13} />
                        </button>
                        <span>{zoom}%</span>
                        <button
                          aria-label="확대"
                          disabled={zoom >= 200}
                          onClick={() => setZoom((z) => Math.min(200, z + 10))}
                        >
                          <Plus size={13} />
                        </button>
                        <button
                          aria-label="사무실 전체 보기"
                          title="창에 맞추기"
                          onClick={() => setZoom(100)}
                        >
                          <Maximize2 size={12} />
                        </button>
                      </div>
                    </div>
                  </>
                )}
                {tab === "members" && (
                  <div className="member-list-view">
                    <div className="section-intro">
                      <h3>함께 만드는 사람들</h3>
                      <p>팀원마다 독립된 Codex 대화 세션으로 일합니다.</p>
                    </div>
                    {members.length ? (
                      members.map((m) => (
                        <button
                          className="member-row"
                          key={m.id}
                          onClick={() => selectMember(m.id)}
                        >
                          <Avatar appearance={m.appearance} color={m.color} />
                          <div>
                            <strong>
                              {m.name}
                              <small>{m.generation}기</small>
                            </strong>
                            <span>
                              {positionLabel[m.position]} · {m.role} · {m.model}
                            </span>
                          </div>
                          <span
                            className={`tiny-status ${m.status} ${workHealth(m, workNow).level}`}
                          >
                            {workHealth(m, workNow).label ||
                              (m.externalSession?.label || statusLabels[m.status] + workElapsed(m, workNow))}
                          </span>
                          <ChevronRight size={16} />
                        </button>
                      ))
                    ) : (
                      <div className="list-empty">
                        <Users size={30} />
                        <h3>첫 동료를 만나볼까요?</h3>
                        <p>부서에 프로젝트를 연결한 뒤 팀원을 추가하세요.</p>
                        <button
                          className="button primary"
                          onClick={() => showHire()}
                        >
                          <Plus size={14} />
                          팀원 추가
                        </button>
                      </div>
                    )}
                  </div>
                )}
                {tab === "handoffs" && (
                  <div className="member-list-view">
                    <div className="section-intro">
                      <h3>다음 사람을 위한 기록</h3>
                      <p>20회마다 자동 작성 · 휴가·해고 시 최신화 · 프로젝트 docs/office에 저장</p>
                    </div>
                    {handoffs.length ? (
                      handoffs.map((m) => (
                        <button
                          className="handoff-row"
                          key={m.id}
                          onClick={() => openHandoffDocument(m)}
                        >
                          <span className="document-icon">
                            <FileText size={21} />
                          </span>
                          <div>
                            <strong>
                              {m.name} · {m.generation}기 인수인계
                            </strong>
                            <span>
                              {handoffOf(m)!.instructionCount}회 지시 ·{" "}
                              {new Date(handoffOf(m)!.at).toLocaleDateString(
                                "ko-KR",
                              )}
                              {handoffOf(m)!.source === "transcript"
                                ? " · 전체 기록"
                                : ""}
                            </span>
                          </div>
                          <ArrowUpRight size={16} />
                        </button>
                      ))
                    ) : (
                      <div className="list-empty">
                        <BookOpen size={32} />
                        <h3>경험이 쌓이면, 기록이 됩니다.</h3>
                        <p>인수인계 문서가 이곳에 차곡차곡 모입니다.</p>
                      </div>
                    )}
                  </div>
                )}
              </section>
              <section className="activity-card">
                <div className="section-header">
                  <h3>
                    <Radio size={14} />
                    사무실 소식
                  </h3>
                  <span>최근 활동</span>
                </div>
                {activities.length ? (
                  activities.map((a) => (
                    <div className="activity-row" key={a.id}>
                      <span className={`activity-marker ${a.type}`} />
                      <p>{a.text}</p>
                      <time>{time(a.at)}</time>
                    </div>
                  ))
                ) : (
                  <div className="activity-empty">
                    <span>✧</span> 조용한 사무실에 첫 이야기를 만들어 주세요.
                  </div>
                )}
              </section>
            </div>
            </WorkspaceWindow>
            <WorkspaceWindow kind="side" label={selected && !erinMemoOpen && !memoDepartmentId ? '대화창' : '정보창'}>
            {department && erinMemoOpen ? (
              <DepartmentNotes key="erin-note" department={{ ...department, note: state?.erinNote || { text: "", updatedAt: null } }} erin={accountant} value={erinNoteDraft ?? state?.erinNote?.text ?? ""} onChange={setErinNoteDraft} onSave={async (_, text) => { await api.setErinNote(text); }} onClose={() => setErinMemoOpen(false)} />
            ) : department && memoDepartmentId === department.id ? (
              <DepartmentNotes
                key={department.id}
                department={department}
                value={noteDrafts[department.id] ?? department.note.text}
                onChange={(text) =>
                  setNoteDrafts((prev) => ({ ...prev, [department.id]: text }))
                }
                onSave={async (id, text) => {
                  await api.setDepartmentNote(id, text);
                }}
                onClose={() => setMemoDepartmentId(undefined)}
              />
            ) : selected ? (
              <ResizableChat
                key={selected.id}
                textSize={chatTextSize}
                onTextSize={step => void perform(() => api.adjustChatTextSize(step))}
                onClose={() => { setSelectedId(undefined); setConversationJump(undefined); }}
                actions={<button className="icon-button chat-history-button" aria-label={`${selected.name} 작업 이력 열기`} title="작업 이력" onClick={()=>setHistoryMemberId(selected.id)}><History size={14}/><span>이력</span></button>}
              >
                {selected.companion && <button className="button" onClick={openErinNote}><StickyNote size={13} />Erin에게 메모 남기기</button>}
                <div className="chat-member">
                  <Avatar
                    appearance={selected.appearance}
                    color={selected.color}
                    size={32}
                  />
                  <div className="chat-member-details">
                    <strong>
                      {selected.name}
                      <span>
                        {selected.generation}기 {archived ? (selected.status === 'vacation' ? '· 휴가 전 대화' : '· 이전 팀원') : ''}
                      </span>
                    </strong>
                    <small>
                      {selected.companion
                        ? "모든 부서 공용 대화 · Office 앱 개발"
                        : `${positionLabel[selected.position]} · ${selected.role}`}
                    </small>
                  </div>
                  <span
                    title={
                      selected.externalSession?.label || workHealth(selected, workNow).label ||
                      statusLabels[selected.status]
                    }
                    className={`status-indicator ${selected.status} ${workHealth(selected, workNow).level}`}
                  />
                </div>
                {!archived && selected.position === "manager" && <button className="button team-chat-button" onClick={()=>setTeamDepartmentId(selected.departmentId)}>To-Do 팀 업무·보고서</button>}
                <div className="instruction-count" title={`현재 세션 총 ${selected.instructionCount}회 · 20회마다 인수인계`}>
                  <div><span>업무 지시</span><strong>{selected.instructionCount === 0 ? 0 : (selected.instructionCount - 1) % 20 + 1}/20</strong><span>다음 인수인계까지 {selected.instructionCount === 0 ? 20 : 19 - (selected.instructionCount - 1) % 20}회</span></div>
                  <progress aria-label="20회 인수인계까지 업무 지시" max={20} value={selected.instructionCount === 0 ? 0 : (selected.instructionCount - 1) % 20 + 1}/>
                </div>
                {!archived && !selected.companion && selected.position === "developer" &&
                  !state?.members.some(member => member.departmentId === selected.departmentId && member.position === "manager") &&
                  <button className="button team-chat-button" type="button"
                    disabled={busy(selected) || !!selected.teamRunId || !!selected.queuedMessages?.length || sending || formBusy}
                    onClick={() => {
                      setFormBusy(true);
                      void perform(() => api.appointManager(selected.id)).finally(() => setFormBusy(false));
                    }}>팀장 자리로 임명</button>}
                {!archived && selected.position === "manager" && <button className="button team-chat-button" type="button"
                  disabled={busy(selected) || !!selected.teamRunId || !!selected.queuedMessages?.length || sending || formBusy}
                  onClick={() => {
                    setManagerRoleDraft({memberId: selected.id, role: selected.role, profileId: selected.roleProfile?.id});
                    void api.roleProfiles().then(setProfiles).catch(error => setToast(error.message));
                  }}>팀장 전문 역할 변경</button>}
                <details className="chat-settings"><summary>모델·추론·접근 권한 설정</summary>
                <div className="model-setting">
                  <Sparkles size={13} />
                  <select
                    aria-label="팀원 Codex 모델"
                    value={selected.model}
                    disabled={archived}
                    title="변경한 모델은 다음 지시부터 적용됩니다"
                    onChange={(e) => {
                      void perform(() =>
                        api.setModel(selected.id, e.target.value),
                      );
                    }}
                  >
                    {!connection?.models.some(
                      (m) => m.model === selected.model,
                    ) && (
                      <option value={selected.model}>{selected.model}</option>
                    )}
                    {connection?.models.map((m) => (
                      <option key={m.id} value={m.model}>
                        {m.displayName}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={12} />
                </div>
                <div className="model-setting reasoning-setting">
                  <BrainCircuit size={13} />
                  <span>추론</span>
                  <ReasoningSelect
                    model={connection?.models.find((m) => m.model === selected.model)}
                    value={selected.reasoningEffort}
                    disabled={archived || connection?.status !== "connected"}
                    label="팀원 추론 수준"
                    onChange={(value) => void perform(() => api.setReasoningEffort(selected.id, value))}
                  />
                  <ChevronDown size={12} />
                </div>
                {!archived && <p className="reasoning-hint">모델과 추론 수준 변경은 다음 업무부터 적용됩니다</p>}
                <div className={`access-setting ${selected.access}`}>
                  <div>
                    <Shield size={13} />
                    <select
                      aria-label="팀원 접근 권한"
                      value={selected.access}
                      disabled={archived || busy(selected)}
                      onChange={(e) =>
                        void perform(() =>
                          api.setAccess(
                            selected.id,
                            e.target.value as AccessLevel,
                          ),
                        )
                      }
                    >
                      {accessOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={12} />
                  </div>
                  <small>
                    {busy(selected) && !archived
                      ? "업무를 마치거나 중지한 뒤 변경할 수 있어요"
                      : accessDescription(selected.access)}
                  </small>
                </div>
                </details>
                {!archived && (selected.progress?.connecting || workHealth(selected, workNow).level !== "normal") && <WorkProgress member={selected} now={workNow} />}
                <div className="session-tools">
                  <select
                    aria-label="팀원 대화 기록"
                    value={selectedId}
                    onChange={(e) => {
                      priorSeat.current = undefined;
                      setConversationJump(undefined);
                      setSelectedId(e.target.value);
                    }}
                  >
                    {allMembers
                      .filter(
                        (m) =>
                          m.departmentId === selected.departmentId &&
                          m.seat === selected.seat,
                      )
                      .sort((a, b) => b.generation - a.generation)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.generation}기 대화{" "}
                          {m.archivedAt ? "· 보관됨" : "· 현재 세션"}
                        </option>
                      ))}
                  </select>
                  {!archived && <button type="button" className="chat-routine-button" onClick={() => setRoutineMemberId(selected.id)}>
                    <Clock3 size={14} />루틴
                  </button>}
                  <button
                    disabled={!selected.handoff && !selected.previousHandoff}
                    title="인수인계 보기"
                    onClick={() => openHandoffDocument(selected)}
                  >
                    <FileText size={14} />
                  </button>
                  {!archived && <button
                    title="인수인계 작성·업데이트"
                    aria-label="인수인계 작성·업데이트"
                    disabled={busy(selected) || connection?.status !== "connected"}
                    onClick={() => void perform(() => api.updateHandoff(selected.id))}
                  ><RefreshCw size={14} /></button>}
                </div>
                <div
                  className="chat-messages"
                  ref={scrollRef}
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    stickToBottom.current =
                      el.scrollHeight - el.scrollTop - el.clientHeight < 70;
                  }}
                >
                  {transcript}
                  {conversationReady && selectedMessages.length < 2 && (
                    <div className="chat-welcome">
                      <Logo />
                      <strong>안녕하세요, {selected.name}입니다.</strong>
                      <p>
                        어떤 일을 함께 해볼까요?
                        <br />
                        아래에 첫 업무를 알려주세요.
                      </p>
                    </div>
                  )}
                  {!archived &&
                    busy(selected) &&
                    !selectedMessages.at(-1)?.running && (
                      <div className="thinking">
                        <span className="spinner" />
                        {workHealth(selected, workNow).label ||
                          (selected.externalSession?.label || statusLabels[selected.status] + workElapsed(selected, workNow))}
                        <span className="typing-dots">···</span>
                      </div>
                    )}
                  {selected.error && (
                    <div className="chat-error">
                      <AlertCircle size={14} />
                      {selected.error}
                    </div>
                  )}
                  {selectedApprovals.map((a) => (
                    <div className="approval-card" key={a.id}>
                      <strong>실행 승인이 필요해요</strong>
                      <p>
                        {a.reason ||
                          "프로젝트 작업을 계속하려면 확인해 주세요."}
                      </p>
                      {a.command && <pre>{a.command}</pre>}
                      {a.cwd && <small>{a.cwd}</small>}
                      <div>
                        <button
                          className="button secondary"
                          onClick={() =>
                            void perform(() => api.approve(a.id, false))
                          }
                        >
                          거절
                        </button>
                        <button
                          className="button primary"
                          onClick={() =>
                            void perform(() => api.approve(a.id, true))
                          }
                        >
                          이번 실행 허용
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                {archived ? (
                  <div className="archived-notice">
                    <Clock3 size={14} />
                    {selected.status === 'vacation' ? '휴가 전 대화입니다. 현재 세션에서 업무를 이어갈 수 있습니다.' : '보관된 대화입니다. 현재 팀원을 선택해 주세요.'}
                  </div>
                ) : selected.ventureMeetingId ? <div className="archived-notice">{VENTURE_NAME} 참여 중<button className="button" onClick={()=>setVentureRunId(selected.ventureMeetingId)}>회의 진행 보기</button></div>
                : selected.externalSession ? <div className="external-session-notice" role="status"><strong>{selected.externalSession.label}</strong><p>{selected.externalSession.state === 'working' ? '작업이 끝날 때까지 기다립니다.' : 'ChatGPT가 세션을 반환하면 같은 대화로 자동 연결됩니다. 점유가 계속되면 ChatGPT에서 해당 대화를 닫아 주세요.'}</p><small>기존 대화와 예약은 보존됩니다. 연결 후 새 지시를 보낼 수 있습니다.</small></div> : selected.teamRunId ? <div className="archived-notice">팀 업무 참여 중 · 업무 지시와 보고는 팀장이 관리합니다.<button className="button" onClick={()=>setTeamDepartmentId(selected.departmentId)}>팀 업무·보고서</button><button className="button" onClick={()=>void perform(()=>api.stopTeam(selected.teamRunId!))}>팀 업무 중지</button></div> : (
                  <div className="composer-wrap"
                    onDragOver={e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault();}}
                    onDrop={e=>{if(e.dataTransfer.files.length){e.preventDefault();void attachFiles(Array.from(e.dataTransfer.files));}}}>
                    {!!selected.queuedMessages?.length && <div className="queued-list" aria-label="예약 업무 목록">
                      {selected.queuedMessages.map((queued,index)=><div className="queued-row" key={queued.id}><span className="queue-order">{index+1}</span><button className="queued-edit" title={queued.text} onClick={()=>{setQueueEdit({memberId:selected.id,id:queued.id,text:queued.text});}}>{queued.attachments?.length?`📎 ${queued.attachments.length} · `:""}{queued.text}</button><button className="icon-button" aria-label={`${index+1}번 예약 취소`} onClick={()=>void perform(()=>api.queueMessage(selected.id,undefined,queued.id))}><X size={12}/></button></div>)}
                    </div>}

                    <Attachments files={draftAttachments[selected.id] || []} onRemove={sending?undefined:id=>setDraftAttachments(prev=>({...prev,[selected.id]:(prev[selected.id] || []).filter(a=>a.id!==id)}))}/>
                    <input ref={attachmentInputRef} className="attachment-file-input" type="file" multiple aria-label="첨부파일 선택" onChange={e=>{void attachFiles(Array.from(e.target.files || []));e.target.value='';}}/>
                    <div className="composer">
                      <ResizablePrompt
                        height={selected.composerHeight}
                        onResize={height=>void perform(()=>api.setComposerHeight(selected.id,height))}
                        aria-label="업무 지시"
                        disabled={sending}
                        onPaste={e=>{if(e.clipboardData.files.length){e.preventDefault();void attachFiles(Array.from(e.clipboardData.files));}}}
                        placeholder={
                          busy(selected)
                            ? "다음 지시를 추가하세요. 예약 순서대로 실행됩니다."
                            : `${selected.name} 님에게 업무를 지시하세요…`
                        }
                        value={drafts[selected.id] || ""}
                        maxLength={60000}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [selected.id]: e.target.value,
                          }))
                        }
                        onKeyDown={(e) => {
                          if (
                            e.key === "Enter" &&
                            !e.shiftKey &&
                            !e.nativeEvent.isComposing
                          ) {
                            e.preventDefault();
                            void send();
                          }
                        }}
                      />
                      <div>
                        <button className="attach-button" type="button" aria-label="파일 첨부" title="이미지·문서 첨부 (최대 10개, 개당 25MB)" disabled={attaching||sending} onClick={()=>attachmentInputRef.current?.click()}><Paperclip size={16}/>{attaching?'첨부 중…':'첨부'}</button>
                        <span>
                          <Folder size={11} />
                          {selected.companion
                            ? state?.officeProject?.split(/[\\/]/).filter(Boolean).at(-1)
                            : department?.projectPath.split(/[\\/]/).filter(Boolean).at(-1)}
                        </span>
                        {busy(selected) ? (
                          <button
                            className="stop-button"
                            title="진행 중인 업무 중지"
                            onClick={() =>
                              void perform(() => api.interrupt(selected.id))
                            }
                          >
                            <Square size={12} />
                          </button>
                        ) : null}
                          <button
                            className="send-button"
                            aria-label={busy(selected) ? "다음 업무 예약" : "업무 지시 보내기"}
                            disabled={
                              sending || attaching || (!drafts[selected.id]?.trim() && !draftAttachments[selected.id]?.length) ||
                              connection?.status !== "connected"
                            }
                            onClick={() => void send()}
                          >
                            <ArrowUp size={17} />
                          </button>
                      </div>
                    </div>
                    <small className="composer-hint">
                      {busy(selected) ? "Enter 예약 · 정상 완료 후 이어서 실행" : "Enter 전송"} · Shift + Enter 줄바꿈 · 파일 드래그·붙여넣기
                      {busy(selected) ? " · 모델 변경은 다음 지시에 적용" : ""}
                    </small>
                  </div>
                )}
              </ResizableChat>
            ) : department ? (
              <aside className="guide-panel branch-directory">
                <div className="directory-heading">
                  <h2>{department.name}</h2>
                  <p>부서 구성원</p>
                </div>
                <div className="directory-section-title">부서 운영</div>
                <button className="directory-person owner" onClick={() => { setAppearance(department.owner.appearance || { gender: "male", style: 0 }); setModal("character"); }}>
                  <Avatar
                    appearance={department.owner.appearance}
                    color={department.owner.color}
                    size={39}
                  />
                  <div>
                    <strong>
                      {department.owner.name} · 대표<span>YOU</span>
                    </strong>
                    <small>내 캐릭터 · 외형 설정</small>
                  </div>
                  <Crown size={13} />
                </button>
                <button
                  className="directory-person"
                  onClick={() =>
                    manager ? selectMember(manager.id) : showHire("manager")
                  }
                >
                  {manager ? (
                    <Avatar
                      appearance={manager.appearance}
                      color={manager.color}
                      size={39}
                    />
                  ) : (
                    <span className="directory-empty-avatar">
                      <BriefcaseBusiness size={18} />
                    </span>
                  )}
                  <div>
                    <strong>{manager ? manager.name : "팀장 자리"}</strong>
                    <small>
                      {manager
                        ? statusLabels[manager.status]
                        : "아직 공석 · 직접 영입하세요"}
                    </small>
                  </div>
                  {manager ? <ChevronRight size={13} /> : <Plus size={13} />}
                </button>
                <div className="directory-section-title">
                  리셉션
                </div>
                <button
                  className="directory-person"
                  onClick={() =>
                    accountant
                      ? selectMember(accountant.id)
                      : showHire("accountant")
                  }
                >
                  {accountant ? (
                    <Avatar
                      appearance={accountant.appearance}
                      color={accountant.color}
                      size={39}
                    />
                  ) : (
                    <span className="directory-empty-avatar">
                      <Users size={18} />
                    </span>
                  )}
                  <div>
                    <strong>
                      {accountant ? accountant.name : "경리 자리"}
                    </strong>
                    <small>
                      {accountant
                        ? statusLabels[accountant.status]
                        : "입구 앞 리셉션 · 영입 가능"}
                    </small>
                  </div>
                  {accountant ? <ChevronRight size={13} /> : <Plus size={13} />}
                </button>
                <div className="directory-section-title">
                  스튜디오 팀원<span>{developers.length} / 11</span>
                </div>
                <div className="directory-developers">
                  {developers.length ? (
                    developers.slice(0, 4).map((m) => (
                      <button key={m.id} onClick={() => selectMember(m.id)}>
                        <Avatar
                          appearance={m.appearance}
                          color={m.color}
                          size={28}
                        />
                        <span>{m.name}</span>
                        <small>
                          {workHealth(m, workNow).label ||
                            (m.externalSession?.label || statusLabels[m.status] + workElapsed(m, workNow))}
                        </small>
                      </button>
                    ))
                  ) : (
                    <p>
                      책상은 준비됐습니다.
                      <br />
                      이제 함께 일할 동료를 영입하세요.
                    </p>
                  )}
                </div>
                <button
                  className="directory-all"
                  onClick={() => setTab("members")}
                >
                  전체 팀원 보기
                  <ArrowUpRight size={12} />
                </button>
                <button className="directory-note" onClick={openOwner}>
                  <span>
                    <StickyNote size={14} />
                    대표실의 부서 메모
                  </span>
                  <p>
                    {department.note.text
                      ? department.note.text.slice(0, 75)
                      : "이 부서에서 기억해 둘 이야기를 적어주세요."}
                  </p>
                  <small>
                    이 부서에만 보관됩니다
                    <ChevronRight size={10} />
                  </small>
                </button>
                <button
                  className="project-card"
                  onClick={() =>
                    void perform(() => api.openProject(department.id))
                  }
                >
                  <FolderOpen size={17} />
                  <div>
                    <small>연결된 프로젝트</small>
                    <strong>{department.projectPath.split(/[\\/]/).filter(Boolean).at(-1)}</strong>
                    <span title={department.projectPath}>
                      {department.projectPath}
                    </span>
                  </div>
                  <ArrowUpRight size={14} />
                </button>
              </aside>
            ) : (
              <aside className="guide-panel">
                <div className="guide-heading">
                  <span className="eyebrow">YOUR OFFICE, YOUR RULES</span>
                  <span className="guide-illustration">
                    <Logo />
                  </span>
                  <h2>
                    좋은 팀은
                    <br />
                    좋은 시작에서.
                  </h2>
                  <p>
                    프로젝트 폴더 하나,
                    <br />
                    그리고 함께 일할 동료면 충분해요.
                  </p>
                </div>
                <div className="setup-steps">
                  <div className={departments.length ? "done" : "current"}>
                    <span>
                      {departments.length ? <Check size={13} /> : "01"}
                    </span>
                    <div>
                      <strong>부서와 프로젝트 연결</strong>
                      <p>팀이 일할 폴더를 정해주세요.</p>
                    </div>
                  </div>
                  <div
                    className={
                      members.length ? "done" : department ? "current" : ""
                    }
                  >
                    <span>{members.length ? <Check size={13} /> : "02"}</span>
                    <div>
                      <strong>나만의 팀원 영입</strong>
                      <p>이름, 역할, Codex 모델을 선택해요.</p>
                    </div>
                  </div>
                  <div
                    className={
                      members.some((m) => m.instructionCount > 0)
                        ? "done"
                        : members.length
                          ? "current"
                          : ""
                    }
                  >
                    <span>03</span>
                    <div>
                      <strong>클릭하고, 업무 시작</strong>
                      <p>캐릭터를 눌러 대화를 나눠보세요.</p>
                    </div>
                  </div>
                </div>
                <div className="handoff-tip">
                  <span>
                    <FileText size={15} />
                    경험은 다음 동료에게
                  </span>
                  <p>
                    20번의 업무 지시가 쌓이면
                    <br />
                    인수인계 문서를 자동으로 작성해요.
                    <br />새 동료는 이 기록을 읽고 시작합니다.
                  </p>
                  <div className="mini-progress">
                    {Array.from({ length: 20 }, (_, i) => (
                      <i key={i} className={i < 14 ? "filled" : ""} />
                    ))}
                  </div>
                  <small>한 세션의 경험, 다음 세션의 출발점.</small>
                </div>
                <button className="guide-link" onClick={() => setModal("help")}>
                  사무실 사용법 살펴보기
                  <ArrowUpRight size={13} />
                </button>
              </aside>
            )}
            </WorkspaceWindow>
          </Workspace>}
          {showWorkspace&&<><div className="breadcrumb">
            <span>워크스페이스</span>
            <ChevronRight size={12} />
            <strong>{department?.name || "시작하기"}</strong>
            <span className="breadcrumb-right">
              <span className="sun-dot" />
              좋은 아이디어가 자라는 중
            </span>
          </div>
          <section className="page-heading">
            <div>
              <span className="eyebrow">LET’S BUILD SOMETHING GOOD</span>
              <h1>
                {department ? department.name : "아이디어가 일하는 곳."}
                <span className="heading-spark">✦</span>
              </h1>
              <p>
                {department
                  ? "각자의 자리에서, 하나의 프로젝트를 함께 만듭니다."
                  : "Codex 팀원들과 함께 나만의 개발 사무실을 시작하세요."}
              </p>
            </div>
            <button
              className="button primary"
              onClick={department ? () => showHire() : () => showDepartment()}
            >
              <Plus size={15} />
              {department ? "팀원 추가" : "첫 부서 만들기"}
            </button>
          </section>
          <section className="stats-row">
            <div>
              <span className="stat-icon mint">
                <Building2 size={17} />
              </span>
              <span>
                <small>운영 중인 부서</small>
                <strong>
                  {departments.length}
                  <em>개</em>
                </strong>
              </span>
            </div>
            <div>
              <span className="stat-icon lavender">
                <Users size={17} />
              </span>
              <span>
                <small>함께하는 팀원</small>
                <strong>
                  {state?.members.length || 0}
                  <em>명</em>
                </strong>
              </span>
            </div>
            <div>
              <span className="stat-icon peach">
                <Activity size={17} />
              </span>
              <span>
                <small>지금 업무 중</small>
                <strong>
                  {working}
                  <em>명</em>
                </strong>
              </span>
              <span className="live-pill">
                <i />
                LIVE
              </span>
            </div>
            <button
              className={`capital-stat ${capital.stale ? "stale" : ""}`}
              onClick={() => setModal("usage")}
              aria-label="이번 주 자본 현황"
            >
              <span className="stat-icon gold">
                <Coins size={17} />
              </span>
              <span>
                <small>이번 주 자본</small>
                <strong>
                  {capital.remaining === null
                    ? "—"
                    : percent(capital.remaining)}
                  <em>{capital.remaining === null ? "미확인" : "%"}</em>
                </strong>
              </span>
              <span className="capital-stat-note">
                {capital.stale ? "지난 값" : "계정 공유"}
                <ChevronRight size={10} />
              </span>
            </button>
          </section>
          <footer className="main-footer">
            <span>
              <Logo small />
              MADE FOR BUILDERS, ONE PIXEL AT A TIME.
            </span>
            <span>
              v0.10.1
              <span className="footer-dot" />
              모든 기록은 이 컴퓨터에 저장됩니다
            </span>
          </footer></>}
        </main>
      </div>
      {managerRoleDraft && <Modal title="팀장 전문 역할 변경" onClose={() => {
        if (!formBusy) setManagerRoleDraft(undefined);
      }}>
        <form onSubmit={async event => {
          event.preventDefault();
          setFormBusy(true);
          try {
            await api.setManagerRole(managerRoleDraft.memberId, managerRoleDraft.role, managerRoleDraft.profileId);
            setManagerRoleDraft(undefined);
          } catch (error) {
            setToast((error as Error).message);
          } finally {
            setFormBusy(false);
          }
        }}>
          <label>인재상
            <select aria-label="팀장 인재상 선택" value={managerRoleDraft.profileId || ""} onChange={event => {
              const profile = profiles.find(item => item.id === event.target.value);
              setManagerRoleDraft({...managerRoleDraft, profileId: profile?.id, role: profile?.name ?? managerRoleDraft.role});
            }}>
              <option value="">직접 입력</option>
              {profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
            </select>
          </label>
          <label>맡을 역할
            <input required maxLength={60} value={managerRoleDraft.role} onChange={event =>
              setManagerRoleDraft({...managerRoleDraft, role: event.target.value, profileId: undefined})}/>
          </label>
          <div className="modal-actions">
            <button type="button" className="button secondary" disabled={formBusy} onClick={() => setManagerRoleDraft(undefined)}>취소</button>
            <button type="submit" className="button primary" disabled={formBusy || !managerRoleDraft.role.trim()}>역할 저장</button>
          </div>
        </form>
      </Modal>}
      {modal === "character" && department && (
        <Modal
          title="내 캐릭터"
          eyebrow="THE PERSON BEHIND THE TEAM"
          onClose={() => {
            if (!formBusy) setModal(undefined);
          }}
        >
          <CharacterPicker value={appearance} onChange={setAppearance} />
          <p className="form-note">
            이 부서에서 사용할 대표 캐릭터입니다. 다른 부서의 외형과 메모는
            바뀌지 않습니다.
          </p>
          <div className="modal-actions">
            <button
              className="button secondary"
              disabled={formBusy}
              onClick={() => setModal(undefined)}
            >
              취소
            </button>
            <button
              className="button primary"
              disabled={formBusy}
              onClick={async () => {
                setFormBusy(true);
                try {
                  await api.setOwnerAppearance(department.id, appearance);
                  setModal(undefined);
                } catch (e) {
                  setToast((e as Error).message);
                } finally {
                  setFormBusy(false);
                }
              }}
            >
              캐릭터 저장
            </button>
          </div>
        </Modal>
      )}
      {!profileEditor && (modal === "department" ||
        modal === "editDepartment" ||
        modal === "hire") && (
        <Modal
          title={
            modal === "hire"
              ? `${positionLabel[position]} 영입`
              : modal === "editDepartment"
                ? "부서 설정"
                : "첫 업무는, 부서 만들기."
          }
          eyebrow={
            modal === "hire" ? "WELCOME TO THE TEAM" : "A NEW PLACE TO BUILD"
          }
          onClose={() => {
            if (!formBusy) setModal(undefined);
          }}
        >
          <form onSubmit={submitForm}>
            <label>
              {modal === "hire" ? "팀원 이름" : "부서 이름"}
              <input
                required
                autoFocus
                maxLength={modal === "hire" ? 20 : 30}
                value={name}
                placeholder={modal === "hire" ? "예: 하늘" : "예: 제품 개발팀"}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            {modal === "hire" ? (
              <>
                {hireSeat !== undefined && <p className="form-note">선택한 {hireSeat + 1}번 자리로 입사합니다.</p>}
                <CharacterPicker
                  value={appearance}
                  onChange={setAppearance}
                  name={name}
                  onName={setName}
                />
                <label>
                  자리
                  <select
                    aria-label="팀원 자리"
                    value={position}
                    onChange={(e) => {
                      const next = e.target.value as Position;
                      setPosition(next);
                      setHireSeat(undefined);
                    }}
                  >
                    <option
                      value="developer"
                      disabled={developers.length >= 11}
                    >
                      개발 팀원 · 중앙 / 별관
                    </option>
                    <option value="manager" disabled={!!manager}>
                      팀장 · 전용 사무실
                    </option>
                    <option value="accountant" disabled={!!accountant}>
                      경리 · ERIN 접수대 자리
                    </option>
                  </select>
                </label>
                <div className="hire-role-profiles">
                  <strong>역할 선택</strong>
                  {position === "manager" && <p className="form-note">전문 역할을 선택하거나 직접 입력하세요. 팀 조율 지침은 To-Do로 팀 업무를 시작할 때 전달합니다.</p>}
                  <div className="role-cards" aria-label="채용 역할 선택">{profiles.map(p=><button type="button" key={p.id} aria-pressed={roleProfileId===p.id} onClick={()=>{setRoleProfileId(p.id);setRole(p.name);}}>{p.name}</button>)}<button type="button" aria-pressed={!roleProfileId} onClick={()=>setRoleProfileId(undefined)}>직접 입력</button></div>
                  {roleProfileId && <p className="form-note">입사 즉시 인재상과 인수인계 자료를 순서대로 확인합니다.</p>}
                  <button type="button" className="button" onClick={()=>setProfileEditor({id:roleProfileId})}>인재상 지침 보기·수정</button>
                </div>
                <label>
                  맡을 역할
                  <input
                    required
                    maxLength={60}
                    value={role}
                    onChange={(e) => {setRole(e.target.value);setRoleProfileId(undefined);}}
                  />
                </label>
                {position === "accountant" && <p className="form-info">경리의 작업 폴더는 부서와 관계없이 Office 프로젝트로 연결됩니다.<br />{state?.officeProject || "Office 프로젝트 연결 필요"}</p>}
                <label>
                  Codex 모델
                  <select
                    required
                    value={model}
                    onChange={(e) => {
                      setModel(e.target.value);
                      setReasoningEffort(resolveReasoning(connection?.models.find((m) => m.model === e.target.value), reasoningEffort));
                    }}
                  >
                    {connection?.models.map((m) => (
                      <option key={m.id} value={m.model}>
                        {m.displayName}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  추론 수준
                  <ReasoningSelect
                    model={connection?.models.find((m) => m.model === model)}
                    value={reasoningEffort}
                    label="입사 시 추론 수준"
                    onChange={setReasoningEffort}
                  />
                </label>
                <label>
                  접근 권한
                  <select
                    aria-label="입사 시 접근 권한"
                    value={access}
                    onChange={(e) => setAccess(e.target.value as AccessLevel)}
                  >
                    {accessOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <p className={`access-description ${access}`}>
                  {accessDescription(access)}
                </p>
                <div className="hire-handoff">
                  <label htmlFor="hire-handoff-document">
                    인수인계 문서 <small>선택 사항</small>
                  </label>
                  <select
                    id="hire-handoff-document"
                    aria-label="인수인계 문서"
                    value={hireHandoff?.path || ""}
                    onChange={(event) => {
                      const match = allMembers.find(
                        (member) => handoffOf(member)?.path === event.target.value,
                      );
                      setSavedHireMemberId(match?.id);
                      setHireHandoff(match && handoffOf(match));
                    }}
                  >
                    <option value="">선택 안 함</option>
                    {allMembers
                      .filter(
                        (member, index, list) =>
                          handoffOf(member) &&
                          list.findIndex(
                            (item) =>
                              handoffOf(item)?.path === handoffOf(member)?.path,
                          ) === index,
                      )
                      .sort((a,b)=>(handoffOf(b)?.at || 0)-(handoffOf(a)?.at || 0))
                      .map((member) => (
                        <option key={member.id} value={handoffOf(member)!.path}>
                          {state?.departments.find(
                            (d) => d.id === member.departmentId,
                          )?.name || "이전 부서"}{" "}
                          · {member.name} {member.generation}기 ·{" "}
                          {new Date(handoffOf(member)!.at).toLocaleDateString(
                            "ko-KR",
                          )}
                        </option>
                      ))}
                    {hireHandoff &&
                      !allMembers.some(
                        (member) => handoffOf(member)?.path === hireHandoff.path,
                      ) && (
                        <option value={hireHandoff.path}>
                          {hireHandoff.path.split(/[\\/]/).pop()}
                        </option>
                      )}
                  </select>
                  <div className="handoff-file-actions">
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() =>
                        void perform(async () => {
                          const document = await api.chooseHandoff();
                          if (document) { setSavedHireMemberId(undefined); setHireHandoff(document); }
                        })
                      }
                    >
                      <FolderOpen size={14} /> 문서 선택
                    </button>
                    {hireHandoff && (
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => setHireHandoff(undefined)}
                      >
                        선택 해제
                      </button>
                    )}
                  </div>
                  {hireHandoff ? (
                    <details className="hire-handoff-preview">
                      <summary>
                        <FileText size={14} />{" "}
                        {hireHandoff.path.split(/[\\/]/).pop()} · 미리보기
                      </summary>
                      <pre>{hireDocumentText ?? "불러오는 중…"}</pre>
                    </details>
                  ) : null}
                  <p className="form-note">
                    선택하면 입장 후 문서를 읽고 지시를 기다립니다. 선택하지
                    않아도 입사할 수 있습니다. 파일은 UTF-8 Markdown·텍스트,
                    200KB를 넘는 파일도 불러올 수 있습니다.
                  </p>
                </div>
                <div className="form-info">
                  <Folder size={16} />
                  <div>
                    <strong>{department?.name}</strong>
                    <span>{department?.projectPath}</span>
                  </div>
                </div>
                <p className="form-note">
                  이 팀원은 독립된 대화 세션으로 프로젝트에서 일합니다.
                  <br />
                  모델과 추론 수준은 입사 후에도 변경할 수 있어요.
                </p>
              </>
            ) : (
              <>
                <label>
                  프로젝트 폴더
                  <button
                    type="button"
                    aria-label="프로젝트 폴더 선택"
                    className="folder-picker"
                    disabled={formBusy}
                    onClick={() =>
                      void perform(async () => {
                        const selectedFolder = await api.folder();
                        if (selectedFolder) setFolder(selectedFolder);
                      })
                    }
                  >
                    <FolderOpen size={19} />
                    <span>{folder || "이 컴퓨터에서 폴더 선택"}</span>
                    <ChevronRight size={15} />
                  </button>
                </label>
                <p className="form-note">
                  부서마다 프로젝트 폴더 하나를 맡습니다.
                  <br />
                  {modal === "editDepartment"
                    ? "폴더를 바꾸면 다음 업무부터 팀장과 일반 팀원이 새 폴더에서 작업합니다."
                    : "이 부서의 팀장과 일반 팀원은 이 폴더에서 작업합니다."}
                </p>
              </>
            )}
            <div className="modal-actions">
              {modal === "editDepartment" && members.length === 0 && (
                <button
                  type="button"
                  className="button danger-text"
                  onClick={() =>
                    void perform(async () => {
                      await api.deleteDepartment(department!.id);
                      setModal(undefined);
                      setDepartmentId(undefined);
                    })
                  }
                >
                  부서 삭제
                </button>
              )}
              <button
                type="button"
                className="button secondary"
                onClick={() => setModal(undefined)}
                disabled={formBusy}
              >
                취소
              </button>
              <button
                type="submit"
                className="button primary"
                disabled={
                  formBusy ||
                  !name.trim() ||
                  (modal === "hire" ? !model || !role.trim() : !folder)
                }
              >
                {formBusy
                  ? "준비 중…"
                  : modal === "hire"
                    ? "팀원 입사시키기"
                    : modal === "editDepartment"
                      ? "저장"
                      : "부서 만들기"}
                <ArrowUpRight size={14} />
              </button>
            </div>
          </form>
        </Modal>
      )}
      {modal === "settings" && (
        <Modal
          title="Codex와 연결하기"
          eyebrow="LOCAL CONNECTION"
          onClose={() => setModal(undefined)}
        >
          <div className={`connection-status ${connection?.status}`}>
            <span className={`connection-dot ${connection?.status}`} />
            <strong>
              {connection?.status === "connected"
                ? "Codex에 연결되어 있습니다"
                : connection?.status === "error"
                  ? "연결을 확인해 주세요"
                  : "Codex에 연결하는 중입니다"}
            </strong>
          </div>
          {connection?.error && <p className="error-box">{connection.error}</p>}
          <dl className="settings-details">
            <dt>계정</dt>
            <dd>{connection?.account || "로그인 확인 중"}</dd>
            <dt>Codex CLI</dt>
            <dd>
              {connection?.binary || state?.codexPath || "자동으로 찾습니다"}
            </dd>
            <dt>사용 가능한 모델</dt>
            <dd>{connection?.models.length || 0}개</dd>
            <dt>작업 권한</dt>
            <dd>팀원별 Read only / Project access / Full access 설정</dd>
            <dt>공용 작업 폴더</dt>
            <dd title={state?.officeProject}>{state?.officeProject || "폴더 선택 필요"}</dd>
          </dl>
          <p className="form-note">
            기존 Codex 로그인을 사용합니다. 로그인이 필요하면 터미널에서{" "}
            <code>codex login</code>을 실행하세요.
          </p>
          <div className="settings-buttons">
            <button
              className="button secondary"
              disabled={connection?.status === "connecting"}
              onClick={() => void perform(() => api.chooseCodex())}
            >
              <FolderOpen size={14} />
              실행 파일 선택
            </button>
            <button
              className="button primary"
              disabled={
                connection?.status === "connecting" ||
                state?.members.some(busy) ||
                false
              }
              onClick={() => void perform(() => api.connect())}
            >
              <RefreshCw size={14} />
              다시 연결
            </button>
          </div>
          <button
            className="data-folder-link"
            onClick={() => void perform(async () => {
              const folder = await api.folder();
              if (folder) await api.setOfficeProject(folder);
            })}
          >
            <FolderOpen size={13} /> 에린·경리 작업 폴더 선택
          </button>
          <button
            className="data-folder-link"
            onClick={() => void perform(() => api.openData())}
          >
            대화 및 인수인계 저장 폴더 열기
            <ArrowUpRight size={13} />
          </button>
        </Modal>
      )}
      {modal === "help" && (
        <Modal
          title="나만의 개발팀 사용법"
          eyebrow="A SMALL FIELD GUIDE"
          onClose={() => setModal(undefined)}
        >
          <div className="help-content">
            <p>
              <strong>1. 부서를 만드세요.</strong> 부서 이름과 실제 프로젝트
              폴더를 선택합니다. 팀원이 입사한 뒤에는 폴더가 고정됩니다.
            </p>
            <p>
              <strong>2. 팀원을 추가하세요.</strong> 이름·역할·모델을
              선택합니다. 팀원마다 별도의 Codex 세션을 사용하고, 같은 부서는
              같은 폴더에서 작업합니다.
            </p>
            <p>
              <strong>3. 캐릭터를 클릭하세요.</strong> 오른쪽 대화창에서
              지시하고, 실시간 응답·명령·파일 변경을 확인합니다. 팀원별로 동시에
              작업할 수 있습니다. 같은 파일의 수정은 팀원 간에 조율해 주세요.
            </p>
            <p>
              <strong>4. 경험을 넘겨주세요.</strong> 사용자 지시 20회가 완료되면
              자동으로 인수인계를 작성합니다. 머리 위의 휴가 버튼을 누르면 팀원이
              인수인계를 남기고 휴가를 다녀옵니다. 복귀한 팀원은 새 대화에서 문서를
              확인하고 기다립니다. 인수인계 작성과 확인은 20회에 포함하지 않습니다.
            </p>
            <p>
              <strong>5. 모델과 기록을 관리하세요.</strong> 모델 변경은 다음
              지시부터 적용됩니다. 대화창 상단에서 이전 기수의 기록을 열 수
              있습니다. 앱을 다시 실행해도 기록과 세션을 이어갑니다.
            </p>
            <p>
              <strong>6. 팀원별 접근 권한을 정하세요.</strong> 입사 화면과
              대화창에서 Read only, Project access, Full access를 선택할 수
              있습니다. Full access는 모든 파일·네트워크 접근을 허용하고 승인
              없이 실행합니다. 권한은 업무를 마치거나 중지한 뒤 변경하며
              신입에게도 이어집니다.
            </p>
            <p>
              <strong>7. 이번 주 자본을 확인하세요.</strong> 상단과 사이드바에
              Codex의 실제 주간 잔여량을 표시합니다. 모든 팀원이 계정 한도를
              공유하며, 자세히 보기에서 초기화 시각과 갱신 상태를 확인할 수
              있습니다.
            </p>
            <p>
              <strong>8. 팀장실과 접수대를 채우세요.</strong> 부서마다 팀장과
              경리를 한 명씩 영입할 수 있습니다. 입구 앞 ERIN의 접수대는 경리
              자리이며, Michael 사무실은 팀장 자리입니다. 두 자리 모두 다른
              팀원과 같은 Codex 대화·권한·인수인계 기능을 사용합니다.
            </p>
            <p>
              <strong>9. Erin에게 메모를 남기세요.</strong> Erin 옆의 메모 버튼이나
              Erin 메모 버튼을 눌러 기록하고, 저장 버튼 또는 ⌘S를 누르세요. 메모와 작성 중인 초안은 부서마다 따로
              관리됩니다.
            </p>
            <p>
              <strong>10. 사무실을 걸어보세요.</strong> 빈 바닥을 클릭하면
              대표가 벽과 가구를 피해 이동합니다. `내 자리`로 대표실에 돌아가고,
              `내 캐릭터`에서 외형을 바꿉니다. 대표 외형은 모든 부서에서
              공유하고 부서에 들어갈 때마다 문으로 등장합니다.
            </p>
            <p>
              <strong>11. 새로운 동료를 만나세요.</strong> 입사 창에서 남성·여성
              스타일과 이름 추천을 확인하고, 스타일 다시 뽑기로 외형을 고릅니다.
              The Office 주요 인물 8명의 3–4등신 픽셀 외형을 고를 수 있습니다.
            </p>
            <div className="form-info">
              <FileText size={18} />
              <p>
                Codex 요약에 실패하면 전체 대화·작업 기록을 인수인계 문서로
                보관합니다. 신입의 확인에 실패하면 다음 지시 전에 다시 읽습니다.
              </p>
            </div>
          </div>
          <div className="modal-actions">
            <button
              className="button primary"
              onClick={() => setModal(undefined)}
            >
              시작해볼게요
              <Check size={14} />
            </button>
          </div>
        </Modal>
      )}
      {modal === "usage" && (
        <Modal
          title="이번 주 자본 현황"
          eyebrow="YOUR WEEKLY CODEX CAPITAL"
          onClose={() => setModal(undefined)}
        >
          <WeeklyCapital
            detailed
            usage={snapshot?.usage}
            bucketId={budgetId}
            onBucket={setBudgetId}
            onRefresh={() => void perform(() => api.refreshUsage())}
          />
          <div className="modal-actions">
            <button
              className="button primary"
              onClick={() => setModal(undefined)}
            >
              확인
              <Check size={14} />
            </button>
          </div>
        </Modal>
      )}
      {documentMember && (
        <Modal
          title={`${documentMember.name} · ${documentMember.generation}기 인수인계`}
          eyebrow="NOTHING GOOD GETS LOST"
          wide
          onClose={() => setDocumentMemberId(undefined)}
        >
          {documentHandoff && <p className="handoff-location"><FolderOpen size={14} /><span>{documentHandoff.path}</span></p>}
          <div className="handoff-document markdown">
            <OfficeMarkdown baseDirectory={documentHandoff?.path.match(/^.*[\\/]/)?.[0]}>
              {documentHandoff ? documentText ?? "불러오는 중…" : "아직 작성된 문서가 없습니다."}
            </OfficeMarkdown>
          </div>
          {confirmHandoffDelete && <div className="handoff-delete-confirm" role="alert">
            <strong>인수인계 파일을 휴지통으로 이동할까요?</strong>
            <p>이 파일을 사용하는 후임의 인수인계 연결도 해제됩니다. 대화 기록과 영입 때 선택했던 외부 원본은 유지됩니다.</p>
            <div>
              <button className="button secondary" disabled={formBusy} onClick={() => setConfirmHandoffDelete(false)}>취소</button>
              <button className="button danger-text" disabled={formBusy || documentBusy} onClick={async () => {
                setFormBusy(true);
                try {
                  await api.deleteHandoff(documentMember.id);
                  setDocumentMemberId(undefined);
                  setConfirmHandoffDelete(false);
                  setHireHandoff(h => h?.path === documentHandoff?.path ? undefined : h);
                } catch(e) { setToast((e as Error).message); }
                finally { setFormBusy(false); }
              }}>{formBusy ? "삭제 중…" : "파일 삭제 확인"}</button>
            </div>
          </div>}
          <div className="modal-actions">
            <button className="button danger-text" disabled={!documentHandoff?.managed || documentBusy || formBusy} title={documentBusy ? "이 문서를 사용하는 팀원의 업무가 끝난 뒤 삭제할 수 있습니다" : "관리 중인 인수인계 파일 삭제"} onClick={() => setConfirmHandoffDelete(true)}><Trash2 size={14} />파일 삭제</button>
            <button
              className="button secondary"
              onClick={() =>
                void perform(() => api.openHandoff(documentMember.id))
              }
            >
              <FolderOpen size={14} />
              {api.platform === "win32" ? "파일 탐색기에서 보기" : "Finder에서 보기"}
            </button>
            <button
              className="button primary"
              onClick={() => setDocumentMemberId(undefined)}
            >
              확인
              <Check size={14} />
            </button>
          </div>
        </Modal>
      )}
      {toast && (
        <div className="toast" role="status">
          <AlertCircle size={16} />
          <span>{toast}</span>
          <button aria-label="알림 닫기" onClick={() => setToast(undefined)}>
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
