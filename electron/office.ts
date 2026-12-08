import { OfficeStore } from "./office-store";
import { CHAT_TEXT_DEFAULT, CHAT_TEXT_MAX, CHAT_TEXT_MIN, CHAT_TEXT_STEP, normalizeWorkspaceLayout } from "./workspace-layout";
import { ThreadConnections, waitForConnection, CONNECTION_STALLED_PREFIX } from "./thread-connections";
import { writeConnectionDiagnostic } from './connection-diagnostics';
import { needsWorkAttention } from "./work-results";
import {UserQuestions,userQuestion,questionItems,USER_QUESTION_POLICY} from "./user-questions";
import type {UserQuestion,UserQuestionItem} from "./types";
import { saveAttachments, validateAttachment, validateAttachmentList, attachmentInput } from "./attachments";
import type { Attachment, AttachmentUpload } from "./types";
import type { ThreadObserver } from "./desktop-thread-observer";
import { TeamCoordinator } from "./team-coordinator";
import { weeklyRemaining } from "./team-protocol";
import { writeTeamReport } from "./team-report";
import { createReportJourney, createUserJourney } from "./choreography";
import type { TeamRun } from "./types";
import { roleCatalog, readRoleProfile, saveRoleProfile } from "./role-profiles";
import { readTodo, writeTodo, migrateDepartmentTodo } from "./todo-file";
import { readProjectGuidelines, writeProjectGuidelines, projectGuidelinesInput } from './project-guidelines';
import {rosterWorkHistory} from './work-history';
import {initialLoungeCompletions,loungeCompletion,upgradeLoungeCompletions} from './lounge';
import type { LoungeCompletion } from './types';
import {LOUNGE_GUARD_SEAT,loungeWalkable,loungePath} from './lounge-choreography';
import {castCharacter} from './cast';
import { isRoutineTime, routineClock, routineIsDue, type DailyRoutine, type RoutineSettings } from './daily-routines';
import {deskBlocks,deskBlockNames,validateDeskBlockNames} from './desk-blocks';
import {VentureWorkflow} from './venture-workflow';
import {VentureTurns} from './venture-turns';
import {canJoinVenture, isActiveVenture, venturePhaseLabel, VENTURE_NAME, type VentureMeeting, type VenturePerson, type VentureRequest} from './venture-types';
import { EventEmitter } from "node:events";
import {
  mkdirSync,
  existsSync,
  readFileSync,
  writeFileSync,
  statSync,
  realpathSync,
  unlinkSync,
} from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { CodexTransport } from "./codex";
import { accessPolicy, isAccessLevel } from "./access";
import { reasoningOptions, resolveReasoning } from "./reasoning";
import { journalLine, finishJournal, isUnreadWorkLog } from "./work-journal";
import { memberInstructions } from "./instructions";
import { writeManagedHandoff, validateManagedHandoff } from "./handoff-files";
import { UsageTracker } from "./usage";
import { isPosition, positionLabel, reservedSeats } from "./positions";
import type {
  OfficeState,
  Member,
  Message,
  Snapshot,
  Approval,
  Connection,
  Handoff,
  AccessLevel,
  Position,
  ChatSize,
  WorkLog,
  Department,
} from "./types";

import {
  appearanceFor,
  isAppearance,
  randomAppearance,
} from "./appearance";
import { developerSeats, isWalkable, ownerHome, type Point } from "./layout";
import type { Appearance } from "./types";

import { createJourney } from "./choreography";
const uid = () => randomUUID();
const emptyState = (): OfficeState => ({
  version: 1,
  departments: [],
  members: [],
  archives: [],
  activities: [],
});
type Active = {
  memberId: string;
  mode: "work" | "handoff" | "onboarding" | "team";
  turnId?: string;
  output: Map<string, string>;
  finalOutput: Map<string, string>;
  resolve: () => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
  deadline: number;
  remainingMs: number;
  userWaits: number;
};
type RoutineRun = { routine: DailyRoutine; day: string; now: () => number };
const routineDeferred = new Error("루틴 실행 조건이 변경되었습니다.");

export class Office extends EventEmitter {
  state: OfficeState;
  connection: Connection = { status: "connecting", models: [] };
  approvals: Approval[] = [];
  readonly usage: UsageTracker;
  private teamCoordinators = new Map<string, TeamCoordinator>();
  private teamStarting = new Set<string>();
  private venture?: VentureWorkflow;
  private readonly ventureTurns: VentureTurns;
  private observer?: ThreadObserver;
  private observing?: Promise<void>;
  private observerGeneration = 0;
  private recovering = new Set<string>();
  private arrivals = new Map<string, Promise<void>>();
  private active = new Map<string, Active>();
  private resumed = new Set<string>();
  private readonly boundProjects = new Map<string, { path: string; hasTurn: boolean }>();
  private readonly threadConnections: ThreadConnections;
  private connectionGeneration = 0;
  private preparingConnections = new Map<string, AbortController>();
  private locks = new Set<string>();
  private readonly checkingRoutines = new Set<string>();
  private readonly routineRetryAt = new WeakMap<DailyRoutine, number>();
  private teamInputs = new Map<string, {id: string | number; memberId: string;questionId:string}>();
  private activeDepartmentId?: string;
  private userPauses=new Map<string,Active>();
  readonly userQuestions=new UserQuestions({
    changed:()=>this.publish(),begin:q=>this.beginUserQuestion(q),visit:(q,back)=>this.visitUser(q,back),finish:q=>this.finishUserQuestion(q),
  });
  private approvalIds = new Map<string, number | string>();
  private publishTimer?: NodeJS.Timeout;
  private readonly streamingMembers = new Set<Member>();
  private readonly store: OfficeStore;
  private changeQueued = false;
  constructor(
    readonly dataDir: string,
    readonly codex: CodexTransport,
    private readonly animationWait: (milliseconds: number) => Promise<void> = (
      milliseconds,
    ) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
    officeProject?: string,
  ) {
    super();
    codex.on('connection-diagnostic', event => writeConnectionDiagnostic(dataDir, event));
    this.ventureTurns = new VentureTurns(codex, dataDir);
    this.threadConnections = new ThreadConnections(codex);
    mkdirSync(dataDir, { recursive: true });
    const file = path.join(dataDir, "office.json");
    this.store = new OfficeStore(file, () => this.state);
    this.state = emptyState();
    if (existsSync(file)) {
      try {
        const parsed = JSON.parse(readFileSync(file, "utf8"));
        if (
          parsed.version !== 1 ||
          !Array.isArray(parsed.members) ||
          !Array.isArray(parsed.departments) ||
          !Array.isArray(parsed.archives) ||
          !Array.isArray(parsed.activities)
        )
          throw new Error("지원하지 않는 데이터 형식");
        this.state = parsed;
      } catch (e) {
        // Preserve damaged data for recovery rather than overwrite it silently.
        const backup = path.join(dataDir, `office-recovery-${Date.now()}.json`);
        writeFileSync(backup, readFileSync(file), { mode: 0o600 });
        this.activity(
          `저장 파일을 읽지 못해 복구 사본을 보관했습니다: ${backup}`,
          "system",
        );
      }
    }
    this.state.officeProject ||= officeProject;
    this.state.loungeCompletions = this.state.loungeCompletions
      ? upgradeLoungeCompletions(this.state, this.state.loungeCompletions)
      : initialLoungeCompletions(this.state);
    if(this.state.loungeGuard&&!loungeWalkable(this.state.loungeGuard.location))this.state.loungeGuard.location={...LOUNGE_GUARD_SEAT};
    const chatTextSize = this.state.chatTextSize ?? CHAT_TEXT_DEFAULT;
    if (!Number.isInteger(chatTextSize) || chatTextSize % CHAT_TEXT_STEP !== 0 || chatTextSize < CHAT_TEXT_MIN || chatTextSize > CHAT_TEXT_MAX) {
      delete this.state.chatTextSize;
    }
    if (this.state.workspaceLayout) {
      try { this.state.workspaceLayout = normalizeWorkspaceLayout(this.state.workspaceLayout); }
      catch { delete this.state.workspaceLayout; }
    }
    const interruptedTeams: TeamRun[]=[];
    for(const team of this.state.teamRuns || []) if(['planning','running','stopping'].includes(team.status)) {
      interruptedTeams.push(team);
      team.status='stopped';team.finishedAt=Date.now();team.reason='앱이 종료되어 팀 업무가 중단되었습니다. 자동으로 재개하지 않습니다.';
      team.events.push({at:Date.now(),kind:'재시작 중단',text:team.reason});
      for(const task of team.tasks)if(['sharing','running','reporting','questioning'].includes(task.status))task.status='interrupted';
    }
    for (const meeting of this.state.ventureMeetings || []) {
      if (!isActiveVenture(meeting)) continue;
      meeting.status = 'stopped';
      meeting.finishedAt = Date.now();
      meeting.notice = '앱이 종료되어 회의가 중단되었습니다.';
      for (const assignment of meeting.assignments) {
        if (['waiting', 'running'].includes(assignment.status)) assignment.status = 'stopped';
      }
    }

    for (const m of [...this.state.members, ...this.state.archives]) {
      for (const log of m.workLogs || []) if (log.status === "running") { log.status = "interrupted"; log.finishedAt = Date.now(); log.items = ["앱이 종료되어 업무가 중단되었습니다."]; }
      if (m.queuedMessage) { (m.queuedMessages ??= []).push({ id: uid(), text: m.queuedMessage }); delete m.queuedMessage; }
      if (m.externalSession) { m.status = 'idle'; delete m.error; }
      delete m.externalSession;
      delete m.teamRunId;
      delete m.ventureMeetingId;
      delete m.progress;
      delete m.journey; // An interrupted animation never resets a conversation or replays an old exit.
      if (!isAccessLevel(m.access)) m.access = "project";
      if (!isPosition(m.position)) m.position = "developer";
      if (!isAppearance(m.appearance)) m.appearance = appearanceFor(m.id);
    }
    // The retired hiring profile must not supply instructions for future turns.
    for (const member of this.state.members) {
      if (member.roleProfile?.id === 'manager') {
        if (member.role === member.roleProfile.name) member.role = '전문 역할 미지정';
        delete member.roleProfile;
      }
    }
    for (const d of this.state.departments) {
      d.owner ??= { name: "나", color: 0 };
      if (!isAppearance(d.owner.appearance))
        d.owner.appearance = { gender: "male", style: 0 };
      if (!d.owner.location || !isWalkable(d.owner.location))
        d.owner.location = { ...ownerHome };
      d.note ??= { text: "", updatedAt: null };
    }
    this.state.ownerAppearance ??= this.state.departments[0]?.owner
      .appearance || { gender: "male", style: 0 };
    for (const d of this.state.departments)
      d.owner.appearance = { ...this.state.ownerAppearance };
    this.usage = new UsageTracker(codex, () => {
      this.emit("usage", this.usage.snapshot);
      for(const coordinator of this.teamCoordinators.values())coordinator.checkBudget();
      if (this.usage.snapshot.ordinaryUsageAllowed === false) this.venture?.stop('Codex가 업무 사용을 제한하여 회의를 중지했습니다.');
    });
    for (const m of this.state.members) {
      if (!["idle", "error"].includes(m.status)) {
        m.status = "error";
        m.error =
          "앱이 닫혀 작업이 중단되었습니다. 대화를 확인하고 다시 지시해 주세요.";
        this.recordWorkResult(m.id, m.error, true);
        for (const msg of m.messages) msg.running = false;
      }
    }
    codex.on("notification", (msg) => this.notification(msg));
    codex.on("request", (msg) => this.serverRequest(msg));
    codex.on("disconnected", (error) => {
      this.venture?.stop('Codex 연결이 종료되어 회의가 중단되었습니다.');
      this.resetSessionConnection();
      this.userQuestions.cancelAll();this.teamInputs.clear();
      this.approvals = [];
      this.connection = {
        ...this.connection,
        status: "error",
        error: error.message,
      };
      this.usage.disconnected();
      for (const run of this.active.values()) run.reject(error);
      this.publish();
    });
    for (const department of this.state.departments) {
      try { this.initializeDepartmentTodo(department); }
      catch (error) { this.activity(`부서 To-Do 분리 확인 필요: ${(error as Error).message}`, 'system', department.id); }
    }
    this.migrateHandoffs();
    for(const team of interruptedTeams)try{team.reportPath=writeTeamReport(this.department(team.departmentId).projectPath,team);}catch(error){team.events.push({at:Date.now(),kind:'보고서 저장 오류',text:(error as Error).message});}
    this.save();
  }
  snapshot(): Snapshot {
    return {
      state: this.state,
      questions: this.userQuestions.snapshot(),
      connection: this.connection,
      approvals: this.approvals,
      usage: this.usage.snapshot,
    };
  }
  save() {
    this.store.save();
  }
  publish() {
    this.save();
    this.publishView();
  }
  private publishView() {
    this.changeQueued = false;
    if (this.publishTimer) {
      clearTimeout(this.publishTimer);
      this.publishTimer = undefined;
    }
    this.streamingMembers.clear();
    this.emit("change", this.snapshot());
  }
  private publishRuntime() {
    this.store.checkpoint();
    if (this.changeQueued) return;
    this.changeQueued = true;
    setImmediate(() => {
      if (this.changeQueued) this.publishView();
    });
  }
  private publishStream(member: Member) {
    this.store.checkpoint();
    this.streamingMembers.add(member);
    if (!this.publishTimer) this.publishTimer = setTimeout(() => {
      this.publishTimer = undefined;
      const progress = Array.from(this.streamingMembers, ({ id, progress }) => ({ id, progress }));
      this.streamingMembers.clear();
      this.emit("stream", progress);
    }, 80);
  }
  activity(
    text: string,
    type: "hire" | "work" | "handoff" | "system",
    departmentId?: string,
  ) {
    this.state.activities.unshift({
      id: uid(),
      text,
      type,
      departmentId,
      at: Date.now(),
    });
    this.state.activities = this.state.activities.slice(0, 150);
  }
  member(id: string) {
    const m = this.state.members.find((m) => m.id === id);
    if (!m) throw new Error("팀원을 찾을 수 없습니다.");
    return m;
  }
  department(id: string) {
    const d = this.state.departments.find((d) => d.id === id);
    if (!d) throw new Error("부서를 찾을 수 없습니다.");
    return d;
  }
  private validateText(value: unknown, title: string, max = 80): string {
    if (typeof value !== "string" || !value.trim() || value.trim().length > max)
      throw new Error(`${title}을(를) 1~${max}자로 입력해 주세요.`);
    return value.trim();
  }
  private project(folder: string) {
    if (
      typeof folder !== "string" ||
      !path.isAbsolute(folder) ||
      !existsSync(folder) ||
      !statSync(folder).isDirectory()
    )
      throw new Error("실제로 존재하는 프로젝트 폴더를 선택해 주세요.");
    return realpathSync(folder);
  }
  createDepartment(name: string, folder: string) {
    name = this.validateText(name, "부서 이름", 30);
    if (this.state.departments.some((d) => d.name === name))
      throw new Error("같은 이름의 부서가 있습니다.");
    const d: Department = {
      id: uid(),
      name,
      projectPath: this.project(folder),
      color: ["#b6e8d1", "#cbbefa", "#f6d49a", "#a8d6f0"][
        this.state.departments.length % 4
      ],
      createdAt: Date.now(),
      todoStorage: 'department' as const,
      owner: {
        name: "나",
        color: 0,
        appearance: {
          ...(this.state.ownerAppearance || {
            gender: "male" as const,
            style: 0,
          }),
        },
        location: { ...ownerHome },
      },
      note: { text: "", updatedAt: null },
    };
    this.state.departments.push(d);
    this.activity(`${name} 부서를 열었습니다.`, "system", d.id);
    this.publish();
    return d;
  }
  updateDepartment(id: string, name: string, folder: string) {
    const d = this.department(id);
    const project = this.project(folder);
    const nextName = this.validateText(name, "부서 이름", 30);
    if (
      this.state.departments.some(
        (other) => other.id !== id && other.name === nextName,
      )
    )
      throw new Error("같은 이름의 부서가 있습니다.");
    if (project === d.projectPath) {
      d.name = nextName;
      this.publish();
      return;
    }

    const worksInDepartment = (member: Member) =>
      member.departmentId === id && !member.companion && member.position !== "accountant";
    const members = this.state.members.filter(worksInDepartment);
    if (this.teamStarting.has(id) || this.venture?.meeting.departmentId === id || members.some(member => this.projectChangeBlocked(member))) {
      throw new Error("이 부서의 진행 중인 업무와 세션 연결을 마친 뒤 프로젝트 폴더를 바꿔 주세요.");
    }

    const previousProject = d.projectPath;
    const previousName = d.name;
    // Relative links in earlier conversations still belong to their original project.
    const previousMessages = [...members, ...this.state.archives.filter(worksInDepartment)]
      .flatMap(member => member.messages.filter(message => !message.projectPath));
    for (const message of previousMessages) message.projectPath = previousProject;
    d.name = nextName;
    d.projectPath = project;
    try { this.save(); }
    catch (error) {
      d.name = previousName;
      d.projectPath = previousProject;
      for (const message of previousMessages) delete message.projectPath;
      throw error;
    }
    for (const member of members) if (member.threadId) this.resumed.delete(member.threadId);
    this.publishView();
  }
  private projectChangeBlocked(member: Member) {
    return this.locks.has(member.id) || this.recovering.has(member.id) ||
      this.threadConnections.hasPending(this.connectionKey(member)) ||
      !!(member.externalSession || member.teamRunId || member.ventureMeetingId) ||
      (member.status !== "idle" && member.status !== "error");
  }
  setOfficeProject(folder: string) {
    const project = this.project(folder);
    const previous = this.state.officeProject;
    if (previous === project) return;
    const usesOffice = (member: Member) => !!member.companion || member.position === "accountant";
    const members = this.state.members.filter(usesOffice);
    if (members.some(member => this.projectChangeBlocked(member)))
      throw new Error("에린과 경리의 업무 및 세션 연결을 마친 뒤 공용 프로젝트 폴더를 바꿔 주세요.");
    const messages = previous ? [...members, ...this.state.archives.filter(usesOffice)]
      .flatMap(member => member.messages.filter(message => !message.projectPath)) : [];
    for (const message of messages) message.projectPath = previous;
    this.state.officeProject = project;
    try { this.save(); }
    catch (error) {
      this.state.officeProject = previous;
      for (const message of messages) delete message.projectPath;
      throw error;
    }
    for (const member of members) if (member.threadId) this.resumed.delete(member.threadId);
    this.publishView();
  }
  deleteDepartment(id: string) {
    this.department(id);
    if (this.venture?.meeting.departmentId === id)
      throw new Error('신사업 발굴 회의가 끝난 후 부서를 삭제해 주세요.');
    if (this.state.members.some((m) => m.departmentId === id))
      throw new Error("팀원이 있는 부서는 삭제할 수 없습니다.");
    this.state.departments = this.state.departments.filter((d) => d.id !== id);
    this.publish();
  }
  setErinNote(text: string) {
    if (typeof text !== "string" || text.length > 60000) throw new Error("메모는 60,000자까지 저장할 수 있습니다.");
    this.state.erinNote = { text, updatedAt: Date.now() };
    this.publish();
  }
  setSharedNote(text:string,base:string){
    if(typeof text!=='string'||text.length>60000)throw new Error('메모는 60,000자까지 저장할 수 있습니다.');
    if((this.state.sharedNote?.text||'')!==base)throw new Error('통합 메모가 변경되었습니다. 현재 내용을 복사한 뒤 새로고침해 주세요.');
    this.state.sharedNote={text,updatedAt:Date.now()};this.publish();
  }
  hireLoungeGuard(appearance:Appearance){
    if(!isAppearance(appearance))throw new Error('경비원 캐릭터를 올바르게 선택해 주세요.');
    const previous=this.state.loungeGuard;
    this.state.loungeGuard={id:previous?.id||uid(),name:castCharacter(appearance).name,appearance:{...appearance},location:{...(previous?.location||LOUNGE_GUARD_SEAT)},hiredAt:previous?.hiredAt||Date.now()};
    this.publish();return this.state.loungeGuard;
  }
  setLoungeGuardLocation(id:string,point:Point){
    const guard=this.state.loungeGuard;if(!guard||guard.id!==id)throw new Error('고용된 경비원을 확인해 주세요.');
    if(!loungeWalkable(point)||!loungePath(guard.location,point).length)throw new Error('가구나 벽 대신 빈 라운지 바닥을 선택해 주세요.');
    guard.location={x:point.x,y:point.y};this.publish();
  }
  acknowledgeLoungeCompletions(ids:string[]){
    if(!Array.isArray(ids)||ids.some(id=>typeof id!=='string'))throw new Error('확인할 완료 업무 ID가 올바르지 않습니다.');
    const selected=new Set(ids);this.state.loungeCompletions=(this.state.loungeCompletions||[]).filter(item=>!selected.has(item.id));this.publish();
  }
  setComposerHeight(id:string,height:number){
    if(!Number.isInteger(height)||height<64||height>480)throw new Error('입력창 높이는 64~480px로 지정해 주세요.');
    this.member(id).composerHeight=height;this.publish();
  }
  setDeskBlockNames(id:string,value:unknown,base:unknown){
    const department=this.department(id),next=validateDeskBlockNames(value),previous=validateDeskBlockNames(base),current=deskBlockNames(department.deskBlockNames);
    if(deskBlocks.some(block=>current[block.id]!==previous[block.id]))throw new Error('다른 곳에서 팀 이름이 변경되었습니다. 편집 내용을 복사한 뒤 새로고침해 주세요.');
    department.deskBlockNames=next;this.publish();
  }
  readDepartmentTodo(id: string) {
    const department = this.department(id);
    if (department.todoStorage !== 'department') { this.initializeDepartmentTodo(department); this.save(); }
    return readTodo(this.project(department.projectPath), id);
  }
  readDepartmentGuidelines(id: string) {
    return readProjectGuidelines(this.project(this.department(id).projectPath));
  }
  saveDepartmentGuidelines(id: string, text: string, base: string | null) {
    return writeProjectGuidelines(this.project(this.department(id).projectPath), text, base);
  }
  readAccountantGuidelines() {
    return readProjectGuidelines(this.project(this.workProject({position:'accountant',departmentId:''})));
  }
  saveAccountantGuidelines(text:string,base:string|null) {
    return writeProjectGuidelines(this.project(this.workProject({position:'accountant',departmentId:''})),text,base);
  }
  saveDepartmentTodo(id: string, text: string, base: string | null) {
    this.readDepartmentTodo(id);
    return writeTodo(this.project(this.department(id).projectPath), text, base, id);
  }
  private initializeDepartmentTodo(department: Department) {
    if (department.todoStorage === 'department') return;
    migrateDepartmentTodo(this.project(department.projectPath), department.id);
    department.todoStorage = 'department';
  }
  setDepartmentNote(id: string, text: string) {
    const department = this.department(id);
    if (typeof text !== "string" || text.length > 60000)
      throw new Error("메모는 60,000자까지 저장할 수 있습니다.");
    department.note = { text, updatedAt: Date.now() };
    this.publish();
  }
  setOwnerAppearance(id: string, appearance: Appearance) {
    if (!isAppearance(appearance))
      throw new Error("사용할 수 없는 캐릭터 스타일입니다.");
    this.department(id);
    this.state.ownerAppearance = { ...appearance };
    for (const d of this.state.departments)
      d.owner.appearance = { ...appearance };
    this.publish();
  }
  setOwnerLocation(id: string, point: Point) {
    if (!point || !isWalkable(point))
      throw new Error("이동할 수 없는 위치입니다.");
    this.department(id).owner.location = { x: point.x, y: point.y };
    this.publish();
  }
  stopTeam(id: string) {
    const coordinator=this.teamCoordinators.get(id);
    if(coordinator)coordinator.stop();
  }
  startVenture(request: VentureRequest) {
    this.requireConnection();
    if (this.venture) throw new Error('이미 신사업 발굴 회의가 진행 중입니다.');
    if (this.usage.snapshot.ordinaryUsageAllowed === false) throw new Error('현재 Codex 사용 제한으로 회의를 시작할 수 없습니다.');
    if (!request || typeof request.departmentId !== 'string' || typeof request.facilitatorId !== 'string'
      || !Array.isArray(request.memberIds) || request.memberIds.some(id => typeof id !== 'string'))
      throw new Error('회의 진행자와 참석자를 선택해 주세요.');
    const department = this.department(request.departmentId);
    const topic = this.validateText(request.topic, '신사업 발굴 주제', 1600);
    const ids = [request.facilitatorId, ...request.memberIds];
    if (new Set(ids).size !== ids.length || request.memberIds.length < 2)
      throw new Error('진행자와 별도로 참석자 두 명 이상을 선택해 주세요.');
    const people = ids.map(id => this.member(id));
    for (const member of people) {
      if (!canJoinVenture(member) || this.recovering.has(member.id) || this.locks.has(member.id))
        throw new Error(`${member.name} 님은 지금 회의에 참석할 수 없습니다.`);
    }
    const participant = (member: Member): VenturePerson => ({
      id: member.id, name: member.name, role: member.role,
      department: this.state.departments.find(item => item.id === member.departmentId)?.name || '공용',
    });
    const meeting: VentureMeeting = {
      id: uid(), departmentId: department.id, topic, facilitator: participant(people[0]),
      members: people.slice(1).map(participant), status: 'running', phase: 'planning', startedAt: Date.now(),
      assignments: [], signals: [], principles: [], cards: [],
    };
    const workflow = new VentureWorkflow(meeting, {
      publish: () => this.publish(),
      execute: (person, phase, prompt, signal) => {
        const member = this.member(person.id);
        this.requireConnection();
        if (member.ventureMeetingId !== meeting.id) throw new Error('회의 참가 상태가 변경되었습니다.');
        const effort = resolveReasoning(this.modelInfo(member.model), member.reasoningEffort);
        return this.ventureTurns.execute(person, member.model, effort, phase, prompt, signal, member.roleProfile?.text);
      },
    });
    this.venture = workflow;
    const history = this.state.ventureMeetings ??= [];
    history.push(meeting);
    for (const member of people) member.ventureMeetingId = meeting.id;
    try { this.publish(); }
    catch (error) {
      this.venture = undefined;
      history.pop();
      for (const member of people) delete member.ventureMeetingId;
      throw error;
    }
    void this.finishVenture(workflow, people).catch(error => console.error(VENTURE_NAME, error.message));
    return meeting.id;
  }
  stopVenture(id: string) {
    if (this.venture?.meeting.id === id) this.venture.stop();
  }
  private async finishVenture(workflow: VentureWorkflow, people: Member[]) {
    const {meeting} = workflow;
    try {
      meeting.cards = await workflow.run();
      meeting.status = 'completed';
    } catch (error) {
      meeting.status = meeting.status === 'stopping' ? 'stopped' : 'failed';
      if (meeting.status === 'failed') meeting.notice = `${venturePhaseLabel[meeting.phase]} · ${(error as Error).message}`;
    } finally {
      meeting.finishedAt = Date.now();
      for (const assignment of meeting.assignments) {
        if (['waiting', 'running'].includes(assignment.status)) assignment.status = 'stopped';
      }
      for (const member of people) delete member.ventureMeetingId;
      this.venture = undefined;
      try { this.publish(); }
      catch (error) {
        meeting.status = 'failed';
        meeting.cards = [];
        meeting.notice = '회의 결과를 아이디어 캐비닛에 저장하지 못했습니다.';
        this.emit('change', this.snapshot());
        throw error;
      }
    }
  }
  async startTeam(managerId:string,stopRemaining:number | undefined,request:string) {
    this.requireConnection();
    const manager=this.member(managerId),department=this.department(manager.departmentId);
    if(manager.position!=='manager')throw new Error('부서 팀장을 선택해 주세요.');
    if(stopRemaining!==undefined && (typeof stopRemaining!=='number'||!Number.isFinite(stopRemaining)||stopRemaining<0||stopRemaining>=100))throw new Error('중지 기준은 잔여 자본 0~99%로 설정해 주세요.');
    request=this.validateText(request,'팀 업무 지시',10000);
    if(this.teamStarting.has(department.id))throw new Error('팀 업무를 준비 중입니다.');
    this.teamStarting.add(department.id);
    try {
      if (this.observing) await this.observing;
      const ready=(m:Member)=>!this.recovering.has(m.id)&&!m.teamRunId&&!m.ventureMeetingId&&!this.locks.has(m.id)&&!m.journey&&(!!m.externalSession||['idle','error'].includes(m.status))&&!m.queuedMessages?.length&&(!m.roleProfile||m.hasOnboarded);
      if(!ready(manager)||(this.state.teamRuns||[]).some(r=>this.department(r.departmentId).projectPath===department.projectPath&&['planning','running','stopping'].includes(r.status)))throw new Error('팀장 또는 부서가 이미 업무 중입니다.');
      const workers=this.state.members.filter(m=>m.departmentId===department.id&&m.position==='developer'&&!m.companion&&ready(m));
      const todo=this.readDepartmentTodo(department.id);
      const run:TeamRun={id:uid(),departmentId:department.id,managerId,managerName:manager.name,members:workers.map(m=>({id:m.id,name:m.name,role:m.role,persona:m.roleProfile?.text,access:m.access,...rosterWorkHistory(m,this.state.teamRuns||[])})),request,stopRemaining,orchestration:'manager',status:'planning',startedAt:Date.now(),todoText:todo.text,todoPath:todo.path,tasks:[],events:[]};
      run.reportPath=writeTeamReport(department.projectPath,run);
      (this.state.teamRuns??=[]).push(run);
      for(const m of [manager,...workers])m.teamRunId=run.id;
      const coordinator=new TeamCoordinator(run,{
        result:(id, text, attention, completion)=>this.recordWorkResult(id, text, attention, {...completion,source:'team'}),
        remaining:()=>weeklyRemaining(this.usage.snapshot),refresh:()=>this.refreshUsage(),
        execute:async(id,prompt,internal,allowed,onMessage)=>{
          await this.waitTeamConnection(this.member(id), allowed);
          let answer='';
          await this.locked(id,async m=>{
            if(!allowed())throw new Error('팀 업무 중지');
            const message = this.message('user',prompt,'team');
            m.messages.push(message);
            onMessage(message.id);
            answer=await this.run(m,prompt,'work',()=>{if(!internal)m.instructionCount++;},allowed);
            if(!internal && m.instructionCount>0 && m.instructionCount%20===0)this.storeHandoff(m,this.transcript(m),'transcript');
            m.status='idle';this.publish();
          },true);
          return answer;
        },
        interrupt:id=>this.interrupt(id,true),
        walk:async(id,managerId,back,allowed,purpose)=>{
          if(!allowed())throw new Error('팀 업무 중지');
          const m=this.member(id),leader=this.member(managerId);
          const journey=createReportJourney(m.seat,leader.seat,back);journey.purpose=purpose;m.journey=journey;m.status='working';this.publish();
          await this.animationWait(Math.max(0,journey.endsAt-Date.now()));
          if(!allowed()){delete m.journey;this.publish();throw new Error('팀 업무 중지');}
          if(back){delete m.journey;m.status=m.threadId && this.active.has(m.threadId)?'working':'idle';}
          this.publish();
        },
        persist:run=>{run.reportPath=writeTeamReport(department.projectPath,run);this.publish();},
        publish:()=>this.publish(),
        release:(run,messageId)=>{
          this.recordWorkResult(run.managerId, run.reason || run.notice || run.managerReport || '팀 업무가 종료되었습니다.', run.status !== 'completed', {source:'manager',messageId,report:run.managerReport});
          for(const m of this.state.members.filter(m=>m.teamRunId===run.id)){delete m.teamRunId;delete m.journey;delete m.progress;if(m.externalSession?.state==='working')m.status='working';else if(m.status!=='error')m.status='idle';}
          this.teamCoordinators.delete(run.id);this.publish();
        },
      });
      this.teamCoordinators.set(run.id,coordinator);this.publish();
      void coordinator.start().catch(error=>console.error("Team coordinator:", error.message));return run.id;
    }finally{this.teamStarting.delete(department.id);}
  }
  private async waitTeamConnection(m: Member, allowed: () => boolean) {
    return this.withConnection(m, async signal => {
      while (allowed()) {
        await waitForConnection(this.observeMember(m), signal);
        if (!allowed()) break;
        if (this.recovering.has(m.id)) {
          await waitForConnection(new Promise(resolve => setTimeout(resolve, 100)), signal);
          continue;
        }
        if (m.externalSession?.state !== 'working') {
          this.recovering.add(m.id);
          try {
            if (m.threadId) await this.ensureThread(m, signal);
            if (m.externalSession) { delete m.externalSession; m.status = 'idle'; this.publish(); }
            return;
          } catch (error) {
            if (!/already has (?:an active|a live local) writer/.test((error as Error).message)) throw error;
            m.externalSession = {state:'unknown',checkedAt:Date.now(),label:'세션 연결 대기 · 다른 Codex의 반환을 기다립니다.'};
            this.publish();
          } finally { this.recovering.delete(m.id); }
        }
        await waitForConnection(new Promise(resolve => setTimeout(resolve, 1000)), signal);
      }
      throw new Error('팀 업무가 중지되었습니다.');
    });
  }
  async instructTeam(id: string, text: string) {
    const coordinator = this.teamCoordinators.get(id);
    if (!coordinator) throw new Error('진행 중인 팀 업무를 찾을 수 없습니다.');
    return coordinator.instruct(this.validateText(text, '팀장 추가 지시', 10000));
  }
  roleProfiles() {
    return roleCatalog.map(role => readRoleProfile(this.state.officeProject!, role.id));
  }
  saveRoleProfile(id: string, text: string, base: string) {
    return saveRoleProfile(this.state.officeProject!, id, text, base);
  }
  hire(
    departmentId: string,
    name: string,
    role: string,
    model: string,
    access: AccessLevel = "project",
    position: Position = "developer",
    appearance: Appearance = randomAppearance(),
    handoffPath?: string,
    reasoningEffort?: string,
    requestedSeat?: number,
    roleProfileId?: string,
  ) {
    if (
      position === "accountant" &&
      this.state.members.some((m) => m.companion || m.position === "accountant")
    )
      throw new Error(
        "이미 경리가 있습니다. 에린은 모든 부서가 공유합니다. 에린을 클릭해 대화하세요.",
      );
    if (!isAppearance(appearance))
      throw new Error("사용할 수 없는 캐릭터 스타일입니다.");
    if (!isPosition(position)) throw new Error("사용할 수 없는 자리입니다.");
    if (!isAccessLevel(access))
      throw new Error("사용할 수 없는 접근 권한입니다.");
    const d = this.department(departmentId);
    this.project(d.projectPath);
    if (position === "accountant") this.project(this.workProject({position, departmentId}));
    const team = this.state.members.filter(
      (m) => m.departmentId === departmentId,
    );
    if (
      position === "developer" &&
      team.filter((m) => m.position === "developer").length >=
        developerSeats.length
    )
      throw new Error("개발 팀원 자리는 부서당 11석입니다.");
    if (position !== "developer" && team.some((m) => m.position === position))
      throw new Error(
        `이 부서에는 이미 ${positionLabel[position]}이 있습니다.`,
      );
    if (!this.connection.models.some((m) => m.model === model))
      throw new Error("사용할 수 있는 Codex 모델을 선택해 주세요.");
    if (reasoningEffort !== undefined) this.validateReasoning(model, reasoningEffort);
    const profile = roleProfileId ? readRoleProfile(this.state.officeProject!, roleProfileId) : undefined;
    const handoff = handoffPath ? this.readHandoff(handoffPath) : undefined;
    if (handoff || profile) this.requireConnection();
    const allowedSeats = position === "developer" ? developerSeats : [reservedSeats[position]];
    if (requestedSeat !== undefined && (!Number.isInteger(requestedSeat) || !allowedSeats.includes(requestedSeat)))
      throw new Error("해당 역할에 사용할 수 없는 자리입니다.");
    const seat = requestedSeat ?? allowedSeats.find(s => !team.some(m => m.seat === s));
    if (seat === undefined || team.some(m => m.seat === seat))
      throw new Error("이미 팀원이 있는 자리입니다. 다른 빈 자리를 선택해 주세요.");
    const m: Member = {
      id: uid(),
      departmentId,
      name: this.validateText(name, "이름", 20),
      role: profile?.name || this.validateText(role, "역할", 60),
      roleProfile: profile,
      model,
      reasoningEffort: resolveReasoning(this.modelInfo(model), reasoningEffort),
      access,
      position,
      appearance: { ...appearance },
      color: seat % 6,
      generation: 1,
      seat,
      status: handoff || profile ? "onboarding" : "idle",
      instructionCount: 0,
      messages: [],
      createdAt: Date.now(),
      hasOnboarded: !handoff && !profile,
      previousHandoff: handoff,
      journey: createJourney("arrival", seat),
    };
    if (handoff) m.previousHandoff = writeManagedHandoff(this.workProject(m), m.id, handoff, true);
    m.messages.push(
      this.message(
        "system",
        `${m.name} 님이 ${d.name}에 입사했습니다. ${profile ? "입장 후 역할 인재상을 먼저 읽고 인수인계 자료를 확인한 뒤 지시를 기다립니다." : handoff ? `입장 후 선택한 인수인계 문서(${path.basename(handoff.path)})를 읽고 업무 지시를 기다립니다.` : "첫 지시를 보내면 전용 Codex 세션이 시작됩니다."}`,
      ),
    );
    this.state.members.push(m);
    if (handoff || profile)
      void this.locked(m.id, async (member) => {
        await this.arrive(member);
        await this.onboard(member);
      }).catch(() => {}); // The lock records onboarding errors; send retries before the first task.
    else void this.arrive(m);
    this.activity(
      `${m.name} 님이 ${d.name}에 입사했습니다.`,
      "hire",
      departmentId,
    );
    this.publish();
    return m;
  }
  readHandoff(file: string): Handoff {
    if (typeof file !== "string" || !path.isAbsolute(file))
      throw new Error("인수인계 문서를 선택해 주세요.");
    if (!/\.(md|markdown|txt)$/i.test(file))
      throw new Error(
        "Markdown(.md, .markdown) 또는 텍스트(.txt) 문서를 선택해 주세요.",
      );
    const info = statSync(file);
    if (!info.isFile())
      throw new Error("인수인계 문서는 일반 파일을 선택해 주세요.");
    const text = readFileSync(file, "utf8");
    if (!text.trim() || text.includes("\u0000") || text.includes("\uFFFD"))
      throw new Error("내용이 있는 UTF-8 텍스트 문서를 선택해 주세요.");
    return {
      text,
      path: file,
      at: Date.now(),
      instructionCount: 0,
      source: "document",
    };
  }
  setWorkspaceLayout(layout: unknown) {
    this.state.workspaceLayout = normalizeWorkspaceLayout(layout);
    this.publish();
  }
  adjustChatTextSize(step: -1 | 0 | 1) {
    if (step !== -1 && step !== 0 && step !== 1) throw new Error('올바른 글자 크기 조절을 선택해 주세요.');
    const current = this.state.chatTextSize ?? CHAT_TEXT_DEFAULT;
    const next = step === 0 ? CHAT_TEXT_DEFAULT : Math.max(CHAT_TEXT_MIN, Math.min(CHAT_TEXT_MAX, current + step * CHAT_TEXT_STEP));
    if (next === current) return;
    this.state.chatTextSize = next;
    this.publish();
  }
  setChatSize(id: string, size: ChatSize) {
    const member = [...this.state.members, ...this.state.archives].find(
      (m) => m.id === id,
    );
    if (!member) throw new Error("팀원을 찾을 수 없습니다.");
    if (!size || !Number.isFinite(size.width) || !Number.isFinite(size.height))
      throw new Error("올바른 대화창 크기를 지정해 주세요.");
    member.chatSize = {
      width: Math.round(Math.min(1200, Math.max(320, size.width))),
      height: Math.round(Math.min(1600, Math.max(440, size.height))),
    };
    this.publish();
  }
  private arrive(m: Member): Promise<void> {
    const current = this.arrivals.get(m.id);
    if (current) return current;
    if (m.journey?.kind !== "arrival") return Promise.resolve();
    const journey = m.journey;
    const promise = this.animationWait(
      Math.max(0, journey.endsAt - Date.now()),
    ).then(() => {
      if (m.journey === journey) delete m.journey;
      this.arrivals.delete(m.id);
      this.publish();
    });
    this.arrivals.set(m.id, promise);
    return promise;
  }
  linkErin(threadId: string, projectPath: string, messages: Message[]) {
    if (!/^[a-zA-Z0-9-]{10,80}$/.test(threadId))
      throw new Error("올바른 대화 세션이 아닙니다.");
    if (
      this.state.members.some(
        (m) =>
          m.companion &&
          (m.externalSession || m.ventureMeetingId || this.recovering.has(m.id) || this.locks.has(m.id) || !["idle", "error"].includes(m.status)),
      )
    )
      throw new Error("에린의 업무나 회의가 끝난 후 연결해 주세요.");
    if (this.state.members.some(m => m.position === 'accountant' && m.ventureMeetingId))
      throw new Error('경리가 참석 중인 회의를 마친 후 연결해 주세요.');
    const d = this.state.departments[0];
    if (!d) throw new Error("부서를 먼저 생성해 주세요.");
    this.state.officeProject = this.project(projectPath);
    let erin = this.state.members.find((m) => m.companion);
    if (!erin) {
      erin = {
        id: uid(),
        departmentId: d.id,
        seat: 9,
        name: "Erin Hannon",
        role: "Office 앱 개발·수정 담당",
        color: 1,
        model:
          this.connection.models.find((m) => m.isDefault)?.model ||
          this.connection.models[0]?.model ||
          "",
        access: "project",
        position: "accountant",
        appearance: { gender: "female", style: 1 },
        generation: 1,
        status: "idle",
        threadId,
        instructionCount: 0,
        messages: [],
        createdAt: Date.now(),
        hasOnboarded: true,
        companion: true,
      };
      // Keep pre-existing reception workers and their transcripts in the archive.
      for (const old of this.state.members.filter(
        (m) => m.position === "accountant",
      )) {
        old.archivedAt = Date.now();
        this.state.archives.push(structuredClone(old));
      }
      this.state.members = this.state.members.filter(
        (m) => m.position !== "accountant",
      );
      this.state.members.push(erin);
    }
    erin.reasoningEffort = resolveReasoning(this.modelInfo(erin.model), erin.reasoningEffort);
    erin.threadId = threadId;
    erin.companion = true;
    erin.name = "Erin Hannon";
    erin.appearance = { gender: "female", style: 1 };
    erin.messages = messages;
    erin.instructionCount = messages.filter((m) => m.role === "user").length;
    this.state.erinId = erin.id;
    this.resumed.delete(threadId);
    this.publish();
    return erin;
  }
  enterDepartment(id: string) {
    this.department(id);this.activeDepartmentId=id;
    this.publish();
  }
  async dismiss(id: string) {
    await this.leave(id, "dismissal");
  }
  private workProject(m: Pick<Member, "position" | "companion" | "departmentId">) {
    if (m.companion || m.position === "accountant") {
      if (!this.state.officeProject) throw new Error("Office 프로젝트 폴더가 설정되지 않았습니다. Office 프로젝트 연결을 확인해 주세요.");
      return this.state.officeProject;
    }
    return this.department(m.departmentId).projectPath;
  }
  private requireAvailableForAppointment(member: Member) {
    if (member.externalSession || this.recovering.has(member.id) || this.locks.has(member.id) ||
        member.teamRunId || member.ventureMeetingId || member.journey || member.queuedMessages?.length ||
        this.teamStarting.has(member.departmentId) || !['idle', 'error'].includes(member.status))
      throw new Error('진행 중이거나 예약된 업무와 이동이 끝난 뒤 변경해 주세요.');
  }
  appointManager(id: string) {
    const member = this.member(id);
    if (member.position !== 'developer' || member.companion)
      throw new Error('이 부서의 일반 팀원을 선택해 주세요.');
    this.requireAvailableForAppointment(member);
    if (this.state.members.some(other => other.departmentId === member.departmentId &&
        (other.position === 'manager' || other.seat === reservedSeats.manager)))
      throw new Error('팀장 자리가 이미 사용 중입니다.');
    member.position = 'manager';
    member.seat = reservedSeats.manager;
    this.activity(`${member.name} 님이 팀장에 임명되었습니다.`, 'system', member.departmentId);
    this.publish();
  }
  setManagerRole(id: string, role: string, roleProfileId?: string) {
    const member = this.member(id);
    if (member.position !== 'manager') throw new Error('부서 팀장을 선택해 주세요.');
    this.requireAvailableForAppointment(member);
    const profile = roleProfileId ? readRoleProfile(this.state.officeProject!, roleProfileId) : undefined;
    member.role = profile?.name ?? this.validateText(role, '역할', 60);
    member.roleProfile = profile;
    if (!member.previousHandoff) member.hasOnboarded = true;
    if (member.threadId) this.resumed.delete(member.threadId);
    this.publish();
  }
  setModel(id: string, model: string) {
    const m = this.member(id);
    if (!this.connection.models.some((x) => x.model === model))
      throw new Error("사용할 수 없는 모델입니다.");
    m.model = model;
    m.reasoningEffort = resolveReasoning(this.modelInfo(model), m.reasoningEffort);
    this.publish();
  }
  private modelInfo(model: string) {
    return this.connection.models.find((m) => m.model === model);
  }
  private validateReasoning(model: string, effort: string) {
    if (!reasoningOptions(this.modelInfo(model)).some((o) => o.reasoningEffort === effort))
      throw new Error("이 모델에서 지원하는 추론 수준을 선택해 주세요.");
  }
  setReasoningEffort(id: string, effort: string) {
    const m = this.member(id);
    this.validateReasoning(m.model, effort);
    m.reasoningEffort = effort;
    this.publish();
  }
  setAccess(id: string, access: AccessLevel) {
    if (!isAccessLevel(access))
      throw new Error("사용할 수 없는 접근 권한입니다.");
    const m = this.member(id);
    if (m.externalSession || this.recovering.has(id) || m.teamRunId || m.ventureMeetingId || this.locks.has(id) || !["idle", "error"].includes(m.status))
      throw new Error("업무를 마치거나 중지한 후 접근 권한을 변경해 주세요.");
    m.access = access;
    this.publish();
  }
  async refreshUsage() {
    if (this.connection.status === "connected") await this.usage.refresh();
  }
  private message(role: Message["role"], text: string, kind?: string): Message {
    return { id: uid(), role, text, kind, at: Date.now() };
  }
  private requireConnection() {
    if (this.connection.status !== "connected")
      throw new Error("Codex 연결을 먼저 확인해 주세요.");
  }
  async connectInfo(binary: string) {
    this.resetSessionConnection();
    this.usage.reset();
    const models: any[] = [];
    let cursor: string | null = null;
    do {
      const page = await this.codex.request("model/list", {
        limit: 100,
        cursor,
      });
      models.push(...page.data.filter((m: any) => !m.hidden));
      cursor = page.nextCursor;
    } while (cursor);
    const account = await this.codex.request("account/read", {
      refreshToken: false,
    });
    if (!account.account)
      throw new Error(
        "Codex 로그인이 필요합니다. 터미널에서 codex login을 실행한 후 다시 연결해 주세요.",
      );
    this.connection = {
      status: "connected",
      binary,
      models,
      account: account.account.email || account.account.type || "Codex",
    };
    // Old saves adopt the catalog default. Reconnects also handle changed support.
    for (const m of this.state.members) {
      const model = this.modelInfo(m.model);
      if (model) m.reasoningEffort = resolveReasoning(model, m.reasoningEffort);
    }
    this.publish();
    await this.refreshUsage();
  }
  resetSessionConnection() {
    this.observerGeneration++;
    this.connectionGeneration++;
    this.resumed.clear();
    this.boundProjects.clear();
    this.threadConnections.reset();
    for (const controller of this.preparingConnections.values()) controller.abort(new Error('세션 연결이 변경되었습니다.'));
  }
  startSessionObserver(observer: ThreadObserver) {
    this.stopSessionObserver();
    this.observer = observer;
  }
  stopSessionObserver() {
    this.observerGeneration++;
    this.observer?.close(); this.observer = undefined;
  }
  async observeExternalSessions(): Promise<void> {
    if (!this.observer || this.connection.status !== 'connected') return;
    if (this.observing) return this.observing;
    const generation = this.observerGeneration;
    const task = Promise.all(this.state.members.map(m => this.observeMember(m, generation))).then(() => {});
    this.observing = task;
    try { await task; } finally { if (this.observing === task) this.observing = undefined; }
  }
  private async observeMember(m: Member, generation = this.observerGeneration) {
    const threadId = m.threadId, observer = this.observer;
    if (!observer || !threadId || this.locks.has(m.id) || this.recovering.has(m.id) || m.journey || this.resumed.has(threadId)) return;
    this.recovering.add(m.id);
    const current = () => generation === this.observerGeneration && this.observer === observer && m.threadId === threadId && this.state.members.includes(m) && !this.locks.has(m.id);
    try {
      const state = await observer.inspect(threadId);
      if (!current()) return;
      const hadConflict = !!m.externalSession || /already has (?:an active|a live local) writer/.test(m.error || '');
      if (state.state === 'working' || state.state === 'idle') {
        m.externalSession = { state: state.state, checkedAt: Date.now(), label: state.state === 'working'
          ? (state.waitingOnApproval ? 'ChatGPT에서 승인 대기 중' : 'ChatGPT에서 업무 중')
          : 'ChatGPT 작업 종료 · 세션 반환 대기 중' };
        m.status = state.state === 'working' ? 'working' : 'idle'; delete m.error; delete m.progress;
        this.publish();
        // A reported idle state is NOT permission to remove another process's lock.
        // Only the normal resume operation may acquire ownership atomically.
        if (state.state === 'working') return;
      } else if (state.state === 'unknown') {
        if (!hadConflict) return;
        m.externalSession = { state: 'unknown', checkedAt: Date.now(), label: '외부 세션 상태 확인 중 · 연결 대기' };
        m.status = 'idle'; delete m.error; delete m.progress;
        this.publish();
        return;
      } else if (!hadConflict) return;
      if (!current()) return;
      try {
        await this.ensureThread(m);
        if (!current()) { this.resumed.delete(threadId); return; }
        delete m.externalSession; delete m.error; m.status = 'idle';
        this.publish();
      } catch (error) {
        if (!current()) return;
        if (!/already has (?:an active|a live local) writer/.test((error as Error).message)) {
          m.externalSession = { state: 'unknown', checkedAt: Date.now(), label: '세션 재연결 대기 · ' + (error as Error).message };
        } else if (!m.externalSession) {
          m.externalSession = { state: 'unknown', checkedAt: Date.now(), label: '다른 Codex가 세션 사용 중 · 연결 대기' };
        }
        m.status = 'idle'; delete m.error; this.publish();
      }
    } finally { this.recovering.delete(m.id); }
  }
  async checkMemberConnection(id: string) {
    const m = this.member(id);
    await this.observeMember(m);
    if (m.externalSession || this.recovering.has(id)) throw new Error(m.externalSession?.label || '세션 연결을 확인하고 있습니다.');
  }
  private async withConnection<T>(m: Member, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController();
    const ownsProgress = !m.progress;
    const previousStatus = m.status;
    const now = Date.now();
    if (ownsProgress) {
      m.status = 'working';
      m.progress = {startedAt: now, lastProgressAt: now, lastSignalAt: now, stage: '세션 연결 중'};
    }
    m.progress!.connecting = true;
    m.progress!.stage = '세션 연결 중';
    this.preparingConnections.set(m.id, controller);
    this.publishRuntime();
    try {
      const result = await work(controller.signal);
      if (controller.signal.aborted) throw controller.signal.reason;
      return result;
    }
    finally {
      if (this.preparingConnections.get(m.id) === controller) this.preparingConnections.delete(m.id);
      if (ownsProgress) { delete m.progress; if (!m.externalSession) m.status = previousStatus; }
      this.publishRuntime();
    }
  }
  private connectionKey(member: Member) {
    return JSON.stringify([member.id, member.threadId]);
  }
  private async ensureThread(m: Member, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) throw signal.reason;
    if (m.threadId && this.resumed.has(m.threadId)) return;
    const d = this.department(m.departmentId);
    const projectPath = this.workProject(m);
    this.project(projectPath);
    const generation = this.connectionGeneration;
    const oldId = m.threadId;
    const binding = oldId ? this.boundProjects.get(oldId) : undefined;
    if (oldId && binding && binding.path !== projectPath) {
      await this.threadConnections.release(oldId, signal);
      if (generation !== this.connectionGeneration || m.threadId !== oldId || !this.state.members.includes(m))
        throw new Error("세션이 변경되어 프로젝트 연결을 다시 확인해야 합니다.");
      this.boundProjects.delete(oldId);
      // Codex cannot resume a thread it created locally before its first turn.
      if (!binding.hasTurn) {
        m.threadId = undefined;
        this.publish();
      }
    }
    signal?.throwIfAborted();
    const access = m.access;
    const policy = accessPolicy(access, projectPath);
    const config = {
      cwd: projectPath,
      runtimeWorkspaceRoots: [projectPath],
      model: m.model,
      approvalPolicy: policy.approvalPolicy,
      sandbox: policy.sandbox,
      developerInstructions: memberInstructions(m, d.name, projectPath),
      config: {thread_unload_delay_secs: 0},
    };
    const expectedThreadId = m.threadId;
    await this.threadConnections.connect(this.connectionKey(m), expectedThreadId, config, result => {
      if (generation !== this.connectionGeneration || m.threadId !== expectedThreadId || !this.state.members.includes(m)) throw new Error("세션이 변경되어 이전 연결 결과를 무시했습니다.");
      if (typeof result?.thread?.id !== 'string' || (expectedThreadId && result.thread.id !== expectedThreadId)) throw new Error('세션 연결 응답의 대화 ID가 일치하지 않습니다.');
      m.threadId = result.thread.id;
      this.boundProjects.set(m.threadId!, { path: projectPath, hasTurn: !!expectedThreadId });
      if (m.model === config.model && m.access === access) this.resumed.add(m.threadId!);
      if (!this.locks.has(m.id) && m.error?.startsWith(CONNECTION_STALLED_PREFIX)) {
        m.status = 'idle'; delete m.error;
        m.messages.push(this.message('system', '세션 연결이 복구되었습니다. 실패·취소된 지시는 실행하지 않았습니다. 필요한 업무를 다시 지시해 주세요.'));
      }
      this.publish();
    }, stage => {
      if (m.progress?.connecting && m.progress.stage !== stage) { m.progress.stage = stage; this.publish(); }
      else if (stage !== '세션 연결 중' && m.externalSession && m.externalSession.state !== 'working' && m.externalSession.label !== stage) { m.externalSession.label = stage; this.publish(); }
    }, signal);
    if (!this.resumed.has(m.threadId!)) await this.ensureThread(m, signal);
  }
  private async run(m:Member,input:string,mode:Active['mode'],started?:()=>void,allowed?:()=>boolean,attachments:Attachment[]=[],beforeFirstTurn?:()=>void):Promise<string> {
    let prompt=input,first=true;const budget={remainingMs:60*60*1000};
    while(true){
      const answer=await this.runTurn(m,prompt,mode,first?started:undefined,allowed,first?attachments:[],budget,first?beforeFirstTurn:undefined);first=false;
      const questions=userQuestion(answer);
      if(!questions)return answer;
      const pending=this.askUser(m,questions,()=>this.locks.has(m.id)&&(!allowed||allowed()));
      const answers=await pending.promise;
      prompt=`사용자 대표의 답변입니다. 기존 업무를 이어서 진행하세요.\n${questions.map(q=>`${q.question}\n답변: ${answers[q.id]}`).join('\n\n')}`;
    }
  }
  private askUser(m:Member,questions:UserQuestionItem[],valid:()=>boolean,approvalId?:string){
    const departmentId=(m.companion||m.position==='accountant')?(this.activeDepartmentId||m.departmentId):m.departmentId;
    return this.userQuestions.enqueue(m.id,departmentId,questions,valid,approvalId);
  }
  private beginUserQuestion(q:UserQuestion){
    const m=this.member(q.memberId),active=m.threadId?this.active.get(m.threadId):undefined;
    if(active){
      if(active.userWaits++===0){active.remainingMs=Math.max(1,active.deadline-Date.now());clearTimeout(active.timer);}
      this.userPauses.set(q.id,active);
    }
    m.status=q.kind==='approval'?'approval':'question';this.recordProgress(m,true,'대표에게 질문 · 답변 대기');
    if(q.kind==='input')m.messages.push(this.message('assistant',`대표에게 질문:\n${q.questions.map(x=>x.question).join('\n')}`,'user-question'));
    if(m.teamRunId)this.teamCoordinators.get(m.teamRunId)?.recordUserInteraction(m.id,'대표에게 질문',q.questions.map(x=>x.question).join('\n'));
  }
  private finishUserQuestion(q:UserQuestion){
    const m=this.state.members.find(m=>m.id===q.memberId),paused=this.userPauses.get(q.id);this.userPauses.delete(q.id);
    if(paused&&--paused.userWaits===0&&m?.threadId&&this.active.get(m.threadId)===paused)this.resumeWorkTimer(paused);
    if(!m)return;
    if(m.journey?.questionId===q.id)delete m.journey;
    if(m.status==='question'||m.status==='approval'){
      m.status=this.approvals.some(a=>a.memberId===m.id)?'approval':this.locks.has(m.id)?'working':'idle';
      this.recordProgress(m,true,'대표 답변 후 업무 계속');
    }
  }
  private async visitUser(q:UserQuestion,back:boolean){
    if(!this.userQuestions.isActive(q.id))throw new Error('질문이 종료되었습니다.');
    const m=this.member(q.memberId),department=this.department(q.departmentId);
    const visited=back&&m.journey?.questionId===q.id?m.journey.route.at(-1):undefined;
    const journey=createUserJourney(m.seat,department.owner.location||ownerHome,back,Date.now(),visited);journey.questionId=q.id;m.journey=journey;this.publish();
    await this.animationWait(Math.max(0,journey.endsAt-Date.now()));
    if(!this.userQuestions.isActive(q.id))throw new Error('질문이 종료되었습니다.');
    if(back&&m.journey===journey)delete m.journey;
    this.publish();
  }
  answerUserQuestion(id:string,answers:Record<string,string>){
    const question=this.userQuestions.snapshot().find(q=>q.id===id);
    if(!question)throw new Error('이미 종료된 질문입니다.');
    this.userQuestions.answer(id,answers);
    const m=this.member(question.memberId),text=question.questions.map(q=>`${q.question}\n답변: ${answers[q.id].trim()}`).join('\n\n');
    m.messages.push(this.message('user',`대표 답변:\n${text}`,'user-answer'));
    if(m.teamRunId)this.teamCoordinators.get(m.teamRunId)?.recordUserInteraction(m.id,'대표 답변',text);
    this.publish();
  }
  private resumeWorkTimer(active:Active){
    active.deadline=Date.now()+active.remainingMs;
    active.timer=setTimeout(()=>{void this.interrupt(active.memberId).catch(()=>{});active.reject(new Error('업무 제한 시간(1시간)을 초과했습니다.'));},active.remainingMs);
  }
  private async runTurn(
    m: Member,
    input: string,
    mode: Active["mode"],
    started?: () => void,
    allowed?: () => boolean,
    attachments: Attachment[] = [],
    budget={remainingMs:60*60*1000},
    beforeDispatch?: () => void,
  ): Promise<string> {
    this.requireConnection();
    validateAttachmentList(attachments);
    if(allowed && !allowed())throw new Error("팀 업무가 중지되었습니다.");
    // Freeze settings before any await so edits always affect the following turn.
    const model = m.model;
    const effort = resolveReasoning(this.modelInfo(model), m.reasoningEffort);
    m.status = mode === "work" || mode === "team" ? "working" : mode;
    m.error = undefined;
    const now = Date.now();
    m.progress = {
      startedAt: now,
      lastProgressAt: now,
      lastSignalAt: now,
      stage: "모델 응답 대기",
    };
    this.publishRuntime();
    await this.withConnection(m, signal => this.ensureThread(m, signal));
    if(allowed && !allowed())throw new Error("팀 업무가 중지되었습니다.");
    if (m.progress) {
      delete m.progress.connecting;
      m.progress.stage = '모델 응답 대기';
      m.progress.startedAt = m.progress.lastProgressAt = m.progress.lastSignalAt = Date.now();
    }
    if (this.active.has(m.threadId!))
      throw new Error("이미 진행 중인 업무가 있습니다.");
    let resolve!: () => void, reject!: (e: Error) => void;
    const completed = new Promise<void>((ok, no) => {
      resolve = ok;
      reject = no;
    });
    // Attach a handler before requesting a turn; a very fast failure can arrive before the RPC response.
    completed.catch(() => {});
    const active: Active = {
      memberId: m.id,
      mode,
      output: new Map(),
      finalOutput: new Map(),
      resolve,
      reject,
      deadline:Date.now()+budget.remainingMs,remainingMs:budget.remainingMs,userWaits:0,
      timer: setTimeout(
        () => {
          void this.interrupt(m.id).catch(() => {});
          reject(new Error("업무 제한 시간(1시간)을 초과했습니다."));
        },
        budget.remainingMs,
      ),
    };
    this.active.set(m.threadId!, active);
    m.status = mode === "work" || mode === "team" ? "working" : mode;
    m.error = undefined;
    this.publishRuntime();
    try {
      const projectPath = this.workProject(m);
      const policy = accessPolicy(
        m.access,
        projectPath,
        mode !== "work",
      );
      const request = {
        threadId: m.threadId,
        model,
        ...(effort === undefined ? {} : { effort }),
        cwd: projectPath,
        runtimeWorkspaceRoots: [projectPath],
        approvalPolicy: policy.approvalPolicy,
        sandboxPolicy: policy.sandboxPolicy,
        input: attachmentInput(input+projectGuidelinesInput(projectPath)+"\n\n<office_user_questions>"+USER_QUESTION_POLICY+"</office_user_questions>", attachments),
      };
      beforeDispatch?.();
      const binding = this.boundProjects.get(m.threadId!);
      if (binding) binding.hasTurn = true;
      const result = await this.codex.request("turn/start", request);
      active.turnId = result.turn.id;
      if(allowed && !allowed()) {
        await this.interrupt(m.id,true).catch(()=>{});
        throw new Error("팀 업무가 중지되었습니다.");
      }
      started?.();
      this.publishRuntime();
      await completed;
      return [...(active.finalOutput.size ? active.finalOutput : active.output).values()].join("\n\n");
    } finally {
      budget.remainingMs=Math.max(1,active.userWaits?active.remainingMs:active.deadline-Date.now());
      delete m.progress;
      clearTimeout(active.timer);
      this.active.delete(m.threadId!);
      this.userQuestions.cancelMember(m.id);
      this.approvals = this.approvals.filter((a) => a.memberId !== m.id);
      for (const msg of m.messages) msg.running = false;
      this.publishRuntime();
    }
  }
  private async locked(id: string, work: (m: Member) => Promise<void>, team = false) {
    if(this.member(id).ventureMeetingId)throw new Error("신사업 발굴 회의에 참여 중입니다.");
    if(this.member(id).externalSession || this.recovering.has(id))throw new Error("외부 세션을 사용 중입니다. 자동 재연결을 기다려 주세요.");
    if(this.member(id).teamRunId && !team)throw new Error("팀 업무에 참여 중입니다. 팀 업무를 중지한 뒤 직접 지시해 주세요.");
    if (this.locks.has(id))
      throw new Error("팀원이 이미 업무를 처리하고 있습니다.");
    this.locks.add(id);
    const m = this.member(id);
    try {
      await work(m);
    } catch (error) {
      delete m.progress;
      if (/already has (?:an active|a live local) writer/.test((error as Error).message)) {
        this.resumed.delete(m.threadId || '');
        m.externalSession = { state: 'unknown', checkedAt: Date.now(), label: '다른 Codex가 세션 사용 중 · 자동 재연결 대기' };
        m.status = 'idle'; delete m.error; this.publish();
        throw error;
      }
      m.status = "error";
      m.error = (error as Error).message;
      m.messages.push(this.message("system", m.error));
      this.publish();
      throw error;
    } finally {
      this.locks.delete(id);
    }
  }
  private recordWorkResult(id: string, text: string, attention = false, completion?: { source: LoungeCompletion['source']; messageId?: string; report?: string }) {
    const member = this.member(id);
    const resultId=uid(),at=Date.now(),kind=attention||needsWorkAttention(text)?'attention':'completed';
    (member.workResults ??= []).push({
      id: resultId, at,
      kind,
      summary: journalLine(text, 300),
    });
    // A team's implementation report is distinct from QA acceptance; show it as
    // a team report even when the head marker correctly requests verification.
    const source = completion?.source ?? 'personal';
    if (kind === 'completed' || (source === 'team' && !attention)) {
      (this.state.loungeCompletions ??= []).push(loungeCompletion(this.state, member, resultId, at, completion?.report ?? text, source, completion?.messageId));
    }
  }
  acknowledgeWorkResults(id: string, resultIds: string[]) {
    if (!Array.isArray(resultIds) || resultIds.some(id => typeof id !== 'string'))
      throw new Error('확인할 업무 결과 ID가 올바르지 않습니다.');
    const member = this.member(id);
    member.workResults = (member.workResults || []).filter(result => !resultIds.includes(result.id));
    this.publish();
  }
  readWorkLog(id: string, logId: string) {
    this.readWorkLogs(id, [logId]);
  }
  readWorkLogs(id: string, logIds: string[]) {
    if (!Array.isArray(logIds) || logIds.some(logId => typeof logId !== 'string'))
      throw new Error('확인할 업무일지 ID가 올바르지 않습니다.');
    const member = this.state.members.find(member => member.id === id) ?? this.state.archives.find(member => member.id === id);
    const ids = new Set(logIds);
    const logs = member?.workLogs?.filter(log => ids.has(log.id) && isUnreadWorkLog(log));
    if (!logs?.length) return;
    const now = Date.now();
    for (const log of logs) log.readAt = Math.max(now, log.finishedAt || log.startedAt);
    this.publish();
  }
  importAttachments(id: string, files: AttachmentUpload[], preview?: (data: Buffer) => string) {
    const member = this.member(id);
    if (member.teamRunId || member.ventureMeetingId || member.externalSession) throw new Error('개인 지시를 보낼 수 있는 팀원을 선택해 주세요.');
    const attachments = saveAttachments(this.workProject(member), id, files, preview);
    (this.state.attachments ??= []).push(...attachments);this.publish();return attachments;
  }
  attachment(id: string) {
    const attachment=this.state.attachments?.find(a=>a.id===id);
    if (!attachment) throw new Error('첨부파일을 찾을 수 없습니다.');
    validateAttachment(attachment);return attachment;
  }
  validateMessage(id: string, text: string, attachmentIds: string[] = []) {
    if (!Array.isArray(attachmentIds) || attachmentIds.some(id=>typeof id!=='string')) throw new Error('첨부파일 목록이 올바르지 않습니다.');
    const attachments=[...new Set(attachmentIds)].map(key=>{
      const attachment=this.attachment(key);
      if (attachment.memberId!==id) throw new Error('다른 팀원의 첨부파일을 사용할 수 없습니다.');
      return attachment;
    });
    validateAttachmentList(attachments);
    if (typeof text!=='string') throw new Error('업무 지시를 입력해 주세요.');
    text=this.validateText(text.trim() || (attachments.length?'첨부한 파일을 확인해 주세요.':''),'업무 지시',60000);
    return {text,attachments};
  }
  queueMessage(id: string, text?: string, queuedId?: string, attachmentIds?: string[]) {
    const m = this.member(id);
    if(m.externalSession)throw new Error(m.externalSession.label);
    if(m.teamRunId || m.ventureMeetingId)throw new Error("팀 업무 또는 신사업 발굴 회의 참여 중에는 개인 예약을 추가·수정할 수 없습니다.");
    if (text === undefined) {
      m.queuedMessages = queuedId ? (m.queuedMessages || []).filter(q => q.id !== queuedId) : [];
      this.publish(); return;
    }
    if (queuedId) {
      const queued = m.queuedMessages?.find(q => q.id === queuedId);
      if (!queued) throw new Error("이미 실행되었거나 취소된 예약입니다.");
      const message=this.validateMessage(id,text,attachmentIds ?? queued.attachments?.map(a=>a.id));
      queued.text=message.text;
      if(message.attachments.length) queued.attachments=message.attachments;else delete queued.attachments;
      this.publish(); return;
    }
    if (!this.locks.has(id) || !["working", "approval", "question"].includes(m.status))
      throw new Error("업무 진행 중에 다음 지시를 예약할 수 있습니다.");
    const message=this.validateMessage(id,text,attachmentIds);
    (m.queuedMessages ??= []).push({ id: uid(), text:message.text, ...(message.attachments.length?{attachments:message.attachments}:{}) });
    this.publish();
  }
  saveRoutine(id: string, settings: RoutineSettings, routineId?: string) {
    const member = this.member(id);
    if (!settings || !isRoutineTime(settings.time) || typeof settings.enabled !== "boolean")
      throw new Error("루틴 시각을 00:00~23:59 사이로 입력해 주세요.");
    const text = this.validateMessage(id, settings.text).text;
    const list = member.routines ?? [];
    const existing = list.find(routine => routine.id === routineId);
    if (routineId !== undefined && !existing) throw new Error("수정할 루틴을 찾을 수 없습니다.");
    const routine: DailyRoutine = {
      id: existing?.id ?? uid(),
      time: settings.time,
      text,
      enabled: settings.enabled,
      lastRunDay: existing?.lastRunDay,
    };
    this.saveRoutines(member, existing ? list.map(item => item === existing ? routine : item) : [...list, routine]);
    return routine;
  }
  deleteRoutine(id: string, routineId: string) {
    const member = this.member(id);
    this.saveRoutines(member, (member.routines ?? []).filter(routine => routine.id !== routineId));
  }
  private saveRoutines(member: Member, routines: DailyRoutine[]) {
    const previous = member.routines;
    member.routines = routines;
    try { this.save(); }
    catch (error) { member.routines = previous; throw error; }
    this.publishView();
  }
  private routinesAllowed() {
    return this.connection.status === "connected" && this.usage.snapshot.ordinaryUsageAllowed !== false;
  }
  private canRunRoutine(member: Member) {
    return this.routinesAllowed() && !this.locks.has(member.id) && !this.recovering.has(member.id) &&
      !member.journey && !member.externalSession && !member.teamRunId && !member.ventureMeetingId &&
      (member.status === "idle" || member.status === "error");
  }
  async runDueRoutines(now: () => number = Date.now) {
    if (!this.routinesAllowed()) return;
    const at = now();
    const clock = routineClock(at);
    const pending: Promise<void>[] = [];
    for (const member of this.state.members) {
      if (!member.routines?.length || this.checkingRoutines.has(member.id) || !this.canRunRoutine(member)) continue;
      const routine = member.routines
        .filter(item => routineIsDue(item, clock) && (this.routineRetryAt.get(item) ?? 0) <= at)
        .sort((a, b) => a.time.localeCompare(b.time))[0];
      if (routine) pending.push(this.startRoutine(member, { routine, day: clock.day, now }));
    }
    await Promise.all(pending);
  }
  private async startRoutine(member: Member, run: RoutineRun) {
    this.checkingRoutines.add(member.id);
    try {
      await this.send(member.id, run.routine.text, undefined, undefined, run);
    } catch (error) {
      // A preflight failure may recover today. A dispatched turn never retries automatically.
      if (run.routine.lastRunDay !== run.day) this.routineRetryAt.set(run.routine, run.now() + 30_000);
      if (this.state.members.includes(member) && !member.externalSession)
        console.error("Office routine:", (error as Error).message);
    } finally {
      this.checkingRoutines.delete(member.id);
    }
  }
  private claimRoutine(member: Member, { routine, day, now }: RoutineRun, log: WorkLog, message: Message) {
    const clock = routineClock(now());
    if (!this.routinesAllowed() || clock.day !== day || !member.routines?.includes(routine) || !routineIsDue(routine, clock))
      throw routineDeferred;
    const previous = routine.lastRunDay;
    routine.lastRunDay = day;
    const logs = member.workLogs ??= [];
    logs.push(log);
    member.messages.push(message);
    // Record the day before sending work so a crash or ambiguous RPC cannot start it twice.
    try { this.save(); }
    catch (error) {
      routine.lastRunDay = previous;
      logs.pop();
      member.messages.pop();
      throw error;
    }
  }
  async send(id: string, text: string, queuedId?: string, attachmentIds?: string[], routineRun?: RoutineRun): Promise<void> {
    const prepared=this.validateMessage(id,text,attachmentIds);text=prepared.text;
    this.requireConnection();
    await this.checkMemberConnection(id);
    if (routineRun && !this.canRunRoutine(this.member(id))) return;
    let deferred = false;
    await this.locked(id, async (m) => {
      if (queuedId) m.queuedMessages = (m.queuedMessages || []).filter(q => q.id !== queuedId);
      const previousStatus = m.status, previousError = m.error;
      let log: WorkLog | undefined;
      let message: Message | undefined;
      const createLog = (): WorkLog => ({
        id: uid(),
        prompt: text,
        request: journalLine(text + (prepared.attachments.length ? ` · 첨부 ${prepared.attachments.map(a => a.name).join(", ")}` : "")),
        startedAt: Date.now(),
        status: "running",
        items: [],
      });
      const createMessage = (): Message => ({
        ...this.message("user", text, routineRun ? "routine" : undefined),
        attachments: prepared.attachments,
      });
      if (!routineRun) {
        log = createLog();
        (m.workLogs ??= []).push(log);
        this.publishRuntime();
      }
      try {
        await this.arrive(m);
        if ((m.previousHandoff || m.roleProfile) && !m.hasOnboarded) await this.onboard(m);
        if (!routineRun) {
          message = createMessage();
          m.messages.push(message);
          this.publishRuntime();
        }
        const answer = await this.run(m, text, "work", () => {
          m.instructionCount++;
        }, undefined, prepared.attachments, routineRun && (() => {
          const scheduledLog = createLog();
          const scheduledMessage = createMessage();
          this.claimRoutine(m, routineRun, scheduledLog, scheduledMessage);
          log = scheduledLog;
          message = scheduledMessage;
          this.publishRuntime();
        }));
        finishJournal(log!, answer, undefined, !!m.companion);
        this.recordWorkResult(m.id, answer, false, {source:'personal',messageId:message!.id});
        this.publishRuntime();
      } catch (error) {
        if (error === routineDeferred) {
          deferred = true;
          m.status = previousStatus;
          m.error = previousError;
          this.publishRuntime();
          return;
        }
        if (log) finishJournal(log, "", (error as Error).message, !!m.companion);
        this.recordWorkResult(m.id, (error as Error).message, true);
        this.publish();
        // Reaching the threshold still saves a handoff when the user stops a turn.
        // Do not start another model task after an explicit interruption.
        if (log && m.instructionCount % 20 === 0 && m.instructionCount > 0 && m.handoff?.instructionCount !== m.instructionCount)
          this.storeHandoff(
            m,
            `${this.transcript(m)}\n\n## 마지막 업무 상태\n${(error as Error).message}`,
            "transcript",
          );
        throw error;
      }
      this.activity(
        `${m.name} 님이 업무를 마쳤습니다.`,
        "work",
        m.departmentId,
      );
      if (m.instructionCount % 20 === 0) await this.prepareHandoff(m);
      m.status = "idle";
      this.publish();
    });
    if (deferred) return;
    const next = this.member(id).queuedMessages?.[0];
    if (next) await this.send(id, next.text, next.id, next.attachments?.map(a=>a.id));
  }
  async interrupt(id: string, fromTeam = false) {
    const m = this.member(id);
    if (m.ventureMeetingId) { this.stopVenture(m.ventureMeetingId); return; }
    if(m.teamRunId && !fromTeam){this.stopTeam(m.teamRunId);return;}
    const preparing = this.preparingConnections.get(id);
    if (preparing) { preparing.abort(new Error('업무를 중지했습니다.')); return; }
    if(m.externalSession)throw new Error("ChatGPT에서 진행 중인 작업은 ChatGPT에서 중지해 주세요.");
    const hadQuestion=this.userQuestions.cancelMember(id);
    for (const [key,input] of this.teamInputs) if(input.memberId===id) {this.teamInputs.delete(key);this.codex.respond(input.id,{answers:{}});}
    {
      for(const approval of this.approvals.filter(a=>a.memberId===id)){this.codex.respond(this.approvalIds.get(approval.id)??approval.id,{decision:'decline'});this.approvalIds.delete(approval.id);}
      this.approvals=this.approvals.filter(a=>a.memberId!==id);this.publish();
    }
    const active = m.threadId ? this.active.get(m.threadId) : undefined;
    if (!active?.turnId && hadQuestion)return;
    if (!active?.turnId)
      throw new Error("세션을 준비하고 있습니다. 잠시 후 중지해 주세요.");
    await this.codex.request("turn/interrupt", {
      threadId: m.threadId,
      turnId: active.turnId,
    });
  }
  private transcript(m: Member) {
    return (
      `# ${m.name} · ${m.role} 인수인계\n\n프로젝트: ${this.workProject(m)}\n세대: ${m.generation}\n업무 지시: ${m.instructionCount}회\n\n${m.previousHandoff ? `## 이전 인수인계\n${m.previousHandoff.text}\n\n` : ""}## 대화 및 작업 기록\n\n` +
      m.messages
        .map(
          (msg) =>
            `### ${msg.role} · ${new Date(msg.at).toISOString()}\n${msg.text}${msg.attachments?.length?"\n첨부파일: "+msg.attachments.map(a=>a.name+" · "+a.path).join("\n"):""}`,
        )
        .join("\n\n")
    );
  }
  private async prepareHandoff(m: Member, force = false) {
    if (!force && m.handoff?.instructionCount === m.instructionCount && existsSync(m.handoff.path)) return;
    m.status = "handoff";
    this.publish();
    let text = "",
      source: Handoff["source"] = "codex";
    if (m.instructionCount > 0) {
      try {
        text = await this.run(
          m,
          "다음 세션에서 이 자리를 맡을 팀원을 위한 간결한 Markdown 인수인계 문서를 작성하세요. 파일을 수정하거나 명령을 실행하지 마세요. 목적은 대화 보관이 아니라 다음 팀원이 업무를 바로 이어갈 수 있게 하는 것입니다. 현재 프로젝트 목적과 반드시 지킬 요구·제약, 핵심 완료 사항과 변경 파일 경로, 남은 업무·차단 사유, 검증 결과, 다음 행동 순서, 꼭 필요한 실행 명령·경로만 적으세요. 완료 내역은 짧게 묶고 중복·오래된 정보는 제거하세요. 이전 인수인계 전문, 대화 전문, 장황한 진행 과정, 도구 출력·로그·코드·diff 전문을 복사하지 말고 필요한 결론과 참조 경로만 남기세요. 보통 UTF-8 기준 5~15KB 정도를 목표로 하고, 가능한 한 200KB 미만으로 작성하세요. 분량을 채우지 말고 핵심 정보만 쓰되 안전·복구에 필요한 중요한 제약이나 미완료 사항은 생략하지 마세요. 추측을 사실처럼 쓰지 마세요. 문서 본문만 출력하세요.",
          "handoff",
        );
      } catch (e) {
        m.messages.push(
          this.message(
            "system",
            `Codex 요약 대신 전체 작업 기록을 인수인계합니다: ${(e as Error).message}`,
          ),
        );
      }
    }
    if (!text.trim()) {
      text = this.transcript(m);
      source = "transcript";
    }
    this.storeHandoff(m, text, source);
  }
  private storeHandoff(m: Member, text: string, source: Handoff["source"]) {
    m.handoff = writeManagedHandoff(this.workProject(m), m.id, {
      text,
      path: "",
      at: Date.now(),
      instructionCount: m.instructionCount,
      source,
    });
    this.activity(
      `${m.name} 님의 인수인계 문서가 준비되었습니다.`,
      "handoff",
      m.departmentId,
    );
    this.publish();
  }
  async updateHandoff(id: string) {
    this.requireConnection();
    await this.locked(id, async m => {
      await this.arrive(m);
      await this.prepareHandoff(m, true);
      m.status = "idle";
      m.error = undefined;
      this.publish();
    });
  }
  getHandoff(id: string) {
    const m = [...this.state.members, ...this.state.archives].find(m => m.id === id);
    if (!m) throw new Error("팀원을 찾을 수 없습니다.");
    const h = m.handoff || m.previousHandoff;
    if (!h) throw new Error("인수인계 문서가 없습니다.");
    return h;
  }
  async deleteHandoff(id: string, remove: (file: string) => Promise<void> = async file => unlinkSync(file)) {
    const h = this.getHandoff(id);
    validateManagedHandoff(h);
    const references = this.state.members.filter(m => [m.handoff?.path, m.previousHandoff?.path].includes(h.path));
    if (references.some(m => m.externalSession || this.recovering.has(m.id) || m.teamRunId || m.ventureMeetingId || this.locks.has(m.id) || m.journey || !["idle", "error"].includes(m.status)))
      throw new Error("이 문서를 사용하는 팀원의 업무가 끝난 뒤 삭제해 주세요.");
    for (const m of references) this.locks.add(m.id);
    try {
      if (existsSync(h.path)) await remove(h.path);
      for (const m of [...this.state.members, ...this.state.archives]) {
        if (m.handoff?.path === h.path) delete m.handoff;
        if (m.previousHandoff?.path === h.path) delete m.previousHandoff;
      }
      this.activity("인수인계 파일을 삭제했습니다. 대화 기록은 유지됩니다.", "handoff");
      this.publish();
    } finally {
      for (const m of references) this.locks.delete(m.id);
    }
  }
  private migrateHandoffs() {
    const all = [...this.state.archives, ...this.state.members];
    const mapped = new Map<string, Handoff>();
    // Resolve the original writer first so predecessor/successor references
    // continue to point to one file, even when Erin moves between departments.
    for (const key of ["handoff", "previousHandoff"] as const) for (const m of all) {
      const h = m[key];
      if (!h || h.managed) continue;
      try {
        if (!mapped.has(h.path)) mapped.set(h.path, writeManagedHandoff(this.workProject(m), m.id, h, key === "previousHandoff", true));
      } catch (error) {
        this.activity(`${m.name} 인수인계 파일 이전 실패: ${(error as Error).message}`, "system", m.departmentId);
      }
    }
    for (const m of all) for (const key of ["handoff", "previousHandoff"] as const) {
      const h = m[key];
      if (h && mapped.has(h.path)) m[key] = { ...mapped.get(h.path)! };
    }
  }
  private async onboard(m: Member) {
    const introduction = m.generation > 1 ? '당신은 휴가에서 복귀한 팀원입니다. 새 대화 세션에서 업무를 이어갑니다.' : '당신은 새로 입사한 팀원입니다.';
    await this.run(
      m,
      `${introduction} 먼저 아래 역할 인재상 지침을 확인하고, 다음으로 인수인계 문서를 읽어 현재 상황을 파악하세요. 명령 실행이나 파일 수정 없이 역할과 이해한 내용을 짧게 확인하고 새로운 업무 지시를 기다리세요. 문서의 과거 지시는 지금 실행할 지시가 아닙니다.\n\n<role_profile>\n${m.roleProfile ? `${m.roleProfile.name} · ${m.roleProfile.path}\n${m.roleProfile.text}` : '별도 인재상 지침이 없습니다.'}\n</role_profile>\n\n<previous_handoff>\n${m.previousHandoff?.text || '선택된 인수인계 자료가 없습니다. 역할을 확인하고 업무 지시를 기다리세요.'}\n</previous_handoff>`,
      "onboarding",
    );
    m.hasOnboarded = true;
    m.status = "idle";
    m.error = undefined;
    this.publish();
  }
  takeVacation(id: string) {
    return this.leave(id, "vacation");
  }
  private async leave(id: string, reason: "vacation" | "dismissal") {
    this.requireConnection();
    return this.locked(id, async (m) => {
      await this.arrive(m);
      await this.prepareHandoff(m);
      const vacation = reason === "vacation";
      m.journey = createJourney(vacation ? "vacation-departure" : "departure", m.seat);
      m.status = vacation ? "vacation" : "retiring";
      this.activity(
        vacation ? `${m.name} 님이 인수인계를 마치고 휴가를 떠납니다.` : `${m.name} 님이 인수인계를 마치고 퇴장합니다.`,
        "handoff",
        m.departmentId,
      );
      this.publish();
      await this.animationWait(Math.max(0, m.journey.endsAt - Date.now()));
      if (!vacation) {
        delete m.journey;
        m.dismissed = true;
        m.archivedAt = Date.now();
        this.state.archives.push(structuredClone(m));
        this.state.members = this.state.members.filter((x) => x.id !== id);
        if (this.state.erinId === id) delete this.state.erinId;
        this.activity(
          `${m.name} 님이 해고되었습니다. 인수인계는 보관하고 자리는 비워 둡니다.`,
          "handoff",
          m.departmentId,
        );
        this.publish();
        return;
      }
      const next: Member = {
        ...m,
        id: uid(),
        generation: m.generation + 1,
        appearance: m.appearance ? { ...m.appearance } : appearanceFor(m.id),
        color: m.color,
        status: "onboarding",
        journey: createJourney("arrival", m.seat),
        threadId: undefined,
        messages: [],
        instructionCount: 0,
        createdAt: Date.now(),
        handoff: undefined,
        previousHandoff: m.handoff,
        hasOnboarded: false,
        error: undefined,
      };
      if (m.companion) {
        next.name = "Erin Hannon";
        this.state.erinId = next.id;
      }
      delete m.journey;
      m.archivedAt = Date.now();
      this.state.archives.push(structuredClone(m));
      this.state.members = this.state.members.map((x) =>
        x.id === id ? next : x,
      );
      next.messages.push(
        this.message(
          "system",
          `${next.name} 님이 휴가에서 돌아왔습니다. 새 대화 세션에서 인수인계 문서를 확인합니다.`,
        ),
      );
      this.activity(
        `${next.name} 님이 휴가에서 돌아왔습니다.`,
        "handoff",
        m.departmentId,
      );
      this.publish();
      this.locks.add(next.id);
      try {
        await this.arrive(next);
        await this.onboard(next);
      } catch (e) {
        next.status = "error";
        next.error = `인수인계 확인 실패: ${(e as Error).message} 다음 업무 지시 때 다시 확인합니다.`;
        next.messages.push(this.message("system", next.error));
        this.publish();
      } finally {
        this.locks.delete(next.id);
      }
    });
  }
  private recordProgress(m: Member, meaningful: boolean, stage?: string) {
    if (!m.progress) return;
    const now = Date.now();
    m.progress.lastSignalAt = now;
    if (meaningful) {
      m.progress.lastProgressAt = now;
      if (stage) m.progress.stage = stage;
    }
  }
  private notification(msg: any) {
    const p = msg.params || {};
    if (msg.method === "account/rateLimits/updated") {
      this.usage.notification(p.rateLimits);
      return;
    }
    if (msg.method === 'thread/closed' || (msg.method === 'thread/status/changed' && p.status?.type === 'notLoaded')) {
      this.resumed.delete(p.threadId);
      this.boundProjects.delete(p.threadId);
    }
    if (msg.method === 'serverRequest/resolved') {const key=`${typeof p.requestId}:${p.requestId}`,pending=this.teamInputs.get(key);this.teamInputs.delete(key);if(pending)this.userQuestions.cancel(pending.questionId);}
    const active = this.active.get(p.threadId);
    if (!active) return;
    const m = this.state.members.find((x) => x.id === active.memberId);
    if (!m) return;
    const accepted = !p.turnId || !active.turnId || p.turnId === active.turnId;
    if (!accepted) return;
    // Usage, hidden reasoning and token heartbeats are signals, not productive progress.
    const meaningful =
      (msg.method === "item/agentMessage/delta" && !!p.delta?.trim()) ||
      (msg.method === "item/commandExecution/outputDelta" &&
        !!p.delta?.trim()) ||
      (["item/started", "item/completed"].includes(msg.method) &&
        [
          "commandExecution",
          "fileChange",
          "agentMessage",
          "plan",
          "mcpToolCall",
        ].includes(p.item?.type));
    const stage =
      p.item?.type === "agentMessage" && p.item.phase === "final_answer"
        ? "최종 답변 수신 · 완료 확인 중"
        : p.item?.type === "agentMessage" && p.item.phase === "commentary"
          ? "진행 상황 수신 · 작업 계속"
        : p.item?.type === "commandExecution" && msg.method === "item/started"
        ? "명령 실행 · 출력 대기"
        : "모델 응답 대기";
    this.recordProgress(m, meaningful, stage);
    if (msg.method === "turn/started") active.turnId = p.turn.id;
    if (msg.method === "item/agentMessage/delta") {
      let item = m.messages.find((x) => x.id === p.itemId);
      if (!item) {
        item = {
          id: p.itemId,
          role: "assistant",
          text: "",
          at: Date.now(),
          running: true,
          kind: active.mode,
        };
        m.messages.push(item);
      }
      item.text += p.delta;
      active.output.set(p.itemId, item.text);
      this.publishStream(m);
    }
    if (msg.method === "item/commandExecution/outputDelta") {
      const item = m.messages.find((x) => x.id === p.itemId);
      if (item) {
        item.text = (item.text + p.delta).slice(0, 24000);
        this.publishStream(m);
      }
    }
    if (msg.method === "item/started" || msg.method === "item/completed") {
      const item = p.item;
      const done = msg.method === "item/completed";
      if (
        item.type === "agentMessage" ||
        item.type === "commandExecution" ||
        item.type === "fileChange" ||
        item.type === "plan" ||
        item.type === "mcpToolCall"
      ) {
        let text = "";
        if (item.type === "agentMessage") {
          text = item.text;
          active.output.set(item.id, text);
          if (done && item.phase === "final_answer") active.finalOutput.set(item.id, text);
        }
        if (item.type === "commandExecution")
          text =
            `$ ${item.command}\n${item.aggregatedOutput || ""}`.slice(
              0,
              24000,
            ) + (item.exitCode != null ? `\n[exit ${item.exitCode}]` : "");
        if (item.type === "fileChange")
          text = item.changes
            .map(
              (c: any) =>
                `${c.kind?.type || "update"}  ${c.path}\n${c.diff || ""}`,
            )
            .join("\n")
            .slice(0, 24000);
        if (item.type === "plan") text = item.text;
        if (item.type === "mcpToolCall")
          text = `${item.server} / ${item.tool}\n${item.status}`;
        const existing = m.messages.find((x) => x.id === item.id);
        const record: Message = {
          id: item.id,
          role: item.type === "agentMessage" ? "assistant" : "tool",
          text,
          at: existing?.at || Date.now(),
          running: !done,
          kind: item.type === "agentMessage" ? active.mode : item.type,
          ...(item.type === "agentMessage" && ["commentary", "partial_answer", "final_answer"].includes(item.phase)
            ? { phase: item.phase } : {}),
        };
        if (existing) Object.assign(existing, record);
        else m.messages.push(record);
        this.publishStream(m);
      }
    }
    if (msg.method === "turn/completed") {
      if (active.turnId && active.turnId !== p.turn.id) return;
      // The terminal payload can carry authoritative messages whose item event
      // was not delivered. Apply them before releasing the turn lock.
      for (const item of p.turn.items || []) {
        if (item.type === "agentMessage") this.notification({
          method: "item/completed",
          params: { threadId: p.threadId, turnId: p.turn.id, item },
        });
      }
      if (p.turn.status === "completed") active.resolve();
      else
        active.reject(
          new Error(
            p.turn.error?.message ||
              (p.turn.status === "interrupted"
                ? "업무를 중지했습니다."
                : "Codex 업무가 실패했습니다."),
          ),
        );
      void this.refreshUsage();
    }
    if (msg.method === "error" && !p.willRetry)
      active.reject(new Error(p.error?.message || "Codex 오류"));
  }
  private serverRequest(msg: any) {
    const active = this.active.get(msg.params?.threadId);
    if(active?.turnId&&msg.params?.turnId&&active.turnId!==msg.params.turnId){this.codex.respond(msg.id,msg.method==='item/tool/requestUserInput'?{answers:{}}:{decision:'decline'});return;}
    if (
      active &&
      [
        "item/commandExecution/requestApproval",
        "item/fileChange/requestApproval",
      ].includes(msg.method)
    ) {
      const m = this.member(active.memberId);
      if (active.mode !== "work" || m.access === "read-only" || (m.teamRunId && !["planning","running"].includes(this.teamCoordinators.get(m.teamRunId)?.run.status || ""))) {
        this.codex.respond(msg.id, { decision: "decline" });
        return;
      }
      m.status = "approval";
      this.approvalIds.set(String(msg.id), msg.id);
      this.approvals.push({
        id: String(msg.id),
        memberId: m.id,
        method: msg.method,
        command: msg.params.command,
        reason: msg.params.reason,
        cwd: msg.params.cwd,
      });
      const question=this.askUser(m,[{id:'approval',question:[msg.params.reason||'명령 실행·파일 변경 승인이 필요합니다.',msg.params.command||''].filter(Boolean).join('\n')}],()=>this.approvals.some(a=>a.id===String(msg.id))&&this.active.get(msg.params.threadId)===active,String(msg.id));
      question.promise.catch(()=>{});
      this.publish();
      return;
    }
    if (msg.method === 'item/tool/requestUserInput' && active) {
      const m=this.member(active.memberId),key=`${typeof msg.id}:${msg.id}`;
      try {
        const questions=questionItems(msg.params.questions);
        this.teamInputs.set(key,{id:msg.id,memberId:m.id,questionId:''});
        const pending=this.askUser(m,questions,()=>this.teamInputs.has(key)&&this.active.get(msg.params.threadId)===active);
        this.teamInputs.set(key,{id:msg.id,memberId:m.id,questionId:pending.id});
        void pending.promise.then(answers=>{
          if(!this.teamInputs.delete(key)||this.active.get(msg.params.threadId)!==active)return;
          this.codex.respond(msg.id,{answers:Object.fromEntries(questions.map(q=>[q.id,{answers:[answers[q.id]]}]))});
        }).catch(()=>{if(this.teamInputs.delete(key)&&this.active.get(msg.params.threadId)===active)this.codex.respond(msg.id,{answers:{}});});
      }catch{this.teamInputs.delete(key);this.codex.respond(msg.id,{answers:{}});}
      return;
    }
    // Unsupported interactive tools must receive a response, otherwise the turn hangs forever.
    if (msg.method === "item/tool/requestUserInput")
      this.codex.respond(msg.id, { answers: {} });
    else if (msg.method === "item/permissions/requestApproval")
      this.codex.respond(msg.id, { permissions: {}, scope: "turn" });
    else if (msg.method === "item/tool/call")
      this.codex.respond(msg.id, {
        contentItems: [
          {
            type: "inputText",
            text: "이 도구는 지원되지 않습니다. 사용자에게 채팅으로 질문하세요.",
          },
        ],
        success: false,
      });
    else this.codex.respond(msg.id, { decision: "decline" });
  }
  approve(id: string, accept: boolean) {
    const a = this.approvals.find((x) => x.id === id);
    if (!a) throw new Error("이미 처리된 요청입니다.");
    this.userQuestions.completeApproval(id);
    const member=this.member(a.memberId);
    if(member.teamRunId && !["planning","running"].includes(this.teamCoordinators.get(member.teamRunId)?.run.status || ""))accept=false;
    // JSON-RPC server IDs can be strings or numbers; preserve the wire ID.
    this.codex.respond(this.approvalIds.get(id) ?? id, {
      decision: accept ? "accept" : "decline",
    });
    this.approvalIds.delete(id);
    this.approvals = this.approvals.filter((x) => x.id !== id);
    const m = this.member(a.memberId);
    const run = m.threadId ? this.active.get(m.threadId) : undefined;
    this.recordProgress(m, true, "승인 처리 후 모델 응답 대기");
    m.status = this.approvals.some((x) => x.memberId === m.id)
      ? "approval"
      : run?.mode === "work" || run?.mode === "team"
        ? "working"
        : run?.mode || "idle";
    this.publish();
  }
  isBusy() {
    return this.locks.size > 0 || this.teamCoordinators.size > 0 || !!this.venture;
  }
}
