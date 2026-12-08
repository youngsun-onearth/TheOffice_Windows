import type {
  Snapshot,
  ConversationPatch,
  Message,
  OfficeProgress,
  UsageSnapshot,
  Department,
  Member,
  AccessLevel,
  Position,
  Appearance,
  Gender,
  Handoff,
  ChatSize,
  TeamRun,
  RoleProfile,
} from "../electron/types";
import type { DailyRoutine, RoutineSettings } from "../electron/daily-routines";
export type {
  WindowBounds,
  WorkspaceLayout,
  UserQuestion,
  Attachment,
  AttachmentUpload,
  Snapshot,
  Department,
  Member,
  Status,
  Message,
  AccessLevel,
  Position,
  Appearance,
  Gender,
  Handoff,
  ChatSize,
  TeamRun,
  RoleProfile,
  UsageSnapshot,
  LoungeGuard,
  UsageBucket,
  UsageWindow,
} from "../electron/types";
export interface TodoFile { path: string; text: string; exists: boolean; }
export interface GuidelinesFile { path: string; text: string; exists: boolean; }
export interface OfficeAPI {
  readonly platform: string;
  setOfficeProject(folder: string): Promise<void>;
  saveRoutine(id: string, settings: RoutineSettings, routineId?: string): Promise<DailyRoutine>;
  deleteRoutine(id: string, routineId: string): Promise<void>;
  startVenture(request:import('../electron/venture-types').VentureRequest):Promise<string>;
  stopVenture(id:string):Promise<void>;
  setDeskBlockNames(id:string,names:import('../electron/desk-blocks').DeskBlockNames,base:import('../electron/desk-blocks').DeskBlockNames):Promise<void>;
  hireLoungeGuard(appearance:Appearance):Promise<import('../electron/types').LoungeGuard>;
  setLoungeGuardLocation(id:string,point:{x:number;y:number}):Promise<void>;
  setSharedNote(text:string,base:string):Promise<void>;
  acknowledgeLoungeCompletions(ids:string[]):Promise<void>;
  setComposerHeight(id:string,height:number):Promise<void>;
  startTeam(managerId: string, stopRemaining: number | undefined, request: string): Promise<string>;
  instructTeam(id: string, text: string): Promise<void>;
  stopTeam(id: string): Promise<void>;
  roleProfiles(): Promise<RoleProfile[]>;
  saveRoleProfile(id: string, text: string, base: string): Promise<RoleProfile>;
  readDepartmentTodo(id: string): Promise<TodoFile>;
  readDepartmentGuidelines(id: string): Promise<GuidelinesFile>;
  saveDepartmentGuidelines(id: string, text: string, base: string | null): Promise<GuidelinesFile>;
  readAccountantGuidelines(): Promise<GuidelinesFile>;
  saveAccountantGuidelines(text: string, base: string | null): Promise<GuidelinesFile>;
  saveDepartmentTodo(id: string, text: string, base: string | null): Promise<TodoFile>;
  snapshot(): Promise<Snapshot>;
  view(): Promise<Snapshot>;
  subscribeProgress(callback: (progress: OfficeProgress) => void): () => void;
  subscribeUsage(callback: (usage: UsageSnapshot) => void): () => void;
  subscribeConversation(callback: (patch: ConversationPatch) => void): () => void;
  watchConversation(id: string, token: number): Promise<Message[]>;
  unwatchConversation(token: number): Promise<void>;
  readConversation(id: string): Promise<Message[]>;
  readHandoff(id: string): Promise<Handoff>;
  subscribe(callback: (snapshot: Snapshot) => void): () => void;
  folder(): Promise<string | null>;
  chooseHandoff(): Promise<Handoff | null>;
  setWorkspaceLayout(layout: import("../electron/types").WorkspaceLayout): Promise<void>;
  setChatSize(id: string, size: ChatSize): Promise<void>;
  adjustChatTextSize(step: -1 | 0 | 1): Promise<void>;
  createDepartment(name: string, folder: string): Promise<Department>;
  updateDepartment(id: string, name: string, folder: string): Promise<void>;
  deleteDepartment(id: string): Promise<void>;
  setErinNote(text: string): Promise<void>;
  setDepartmentNote(id: string, text: string): Promise<void>;
  setOwnerAppearance(id: string, appearance: Appearance): Promise<void>;
  setOwnerLocation(id: string, point: { x: number; y: number }): Promise<void>;
  hire(
    departmentId: string,
    name: string,
    role: string,
    model: string,
    access?: AccessLevel,
    position?: Position,
    appearance?: Appearance,
    handoffPath?: string,
    reasoningEffort?: string,
    requestedSeat?: number,
    roleProfileId?: string,
  ): Promise<Member>;
  appointManager(id: string): Promise<void>;
  setManagerRole(id: string, role: string, roleProfileId?: string): Promise<void>;
  setModel(id: string, model: string): Promise<void>;
  setReasoningEffort(id: string, effort: string): Promise<void>;
  setAccess(id: string, access: AccessLevel): Promise<void>;
  refreshUsage(): Promise<void>;
  send(id: string, text: string, attachments?: string[]): Promise<void>;
  openLink(href: string, baseDirectory?: string): Promise<void>;
  importAttachments(id: string, files: import("../electron/types").AttachmentUpload[]): Promise<import("../electron/types").Attachment[]>;
  revealAttachment(id: string): Promise<void>;
  readWorkLog(id: string, logId: string): Promise<void>;
  readWorkLogs(id: string, logIds: string[]): Promise<void>;
  acknowledgeWorkResults(id: string, resultIds: string[]): Promise<void>;
  queueMessage(id: string, text?: string, queuedId?: string, attachments?: string[]): Promise<void>;
  dismiss(id: string): Promise<void>;
  enterDepartment(id: string): Promise<void>;
  linkErin(
    threadId: string,
    projectPath: string,
    messages: import("./api").Message[],
  ): Promise<Member>;
  takeVacation(id: string): Promise<void>;
  interrupt(id: string): Promise<void>;
  answerUserQuestion(id:string,answers:Record<string,string>):Promise<void>;
  approve(id: string, accept: boolean): Promise<void>;
  connect(): Promise<void>;
  chooseCodex(): Promise<void>;
  openProject(id: string): Promise<void>;
  openHandoff(id: string): Promise<void>;
  updateHandoff(id: string): Promise<void>;
  deleteHandoff(id: string): Promise<void>;
  openData(): Promise<void>;
}
declare global {
  interface Window {
    office: OfficeAPI;
  }
}
export const api = window.office;
