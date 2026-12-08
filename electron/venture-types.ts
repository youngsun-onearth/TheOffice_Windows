import type {Member} from './types';

export const VENTURE_NAME = '신사업 발굴 회의';
export const VENTURE_HQ = '신사업 본부';

export const venturePhases = ['planning', 'research', 'assigning', 'ideating', 'curating'] as const;
export type VenturePhase = typeof venturePhases[number];
export type VentureStatus = 'running' | 'stopping' | 'completed' | 'stopped' | 'failed';

export const venturePhaseLabel: Record<VenturePhase, string> = {
  planning: '시장 조사 지시',
  research: '시장 신호 조사',
  assigning: '교차 발상 배정',
  ideating: '교차 분야 발상',
  curating: '최종 카드 정리',
};

export interface VentureRequest {
  departmentId: string;
  topic: string;
  facilitatorId: string;
  memberIds: string[];
}

export interface VenturePerson {
  id: string;
  name: string;
  role: string;
  department: string;
}

export interface VentureSource {
  title: string;
  publisher: string;
  url: string;
  date: string;
  evidence: string;
  side: 'support' | 'counter';
  opened: boolean;
}

export interface VentureSignal {
  id: string;
  memberId: string;
  observation: string;
  market: string;
  inference: string;
  limitation: string;
  sources: VentureSource[];
  strength: 'corroborated' | 'single' | 'exploratory';
}

export interface VenturePrinciple {
  id: string;
  memberId: string;
  principle: string;
  mechanism: string;
}

export interface VentureContribution {
  memberId: string;
  change: string;
}

export interface VentureIdea {
  id: string;
  title: string;
  summary: string;
  buyer: string;
  reason: string;
  alternative: string;
  signalId: string;
  assumption: string;
  contributions: VentureContribution[];
}

export interface VentureAssignment {
  id: string;
  phase: 'research' | 'ideating';
  memberId: string;
  instruction: string;
  status: 'waiting' | 'running' | 'completed' | 'failed' | 'stopped';
  detail?: string;
}

export interface VentureMeeting {
  id: string;
  departmentId: string;
  topic: string;
  facilitator: VenturePerson;
  members: VenturePerson[];
  status: VentureStatus;
  phase: VenturePhase;
  startedAt: number;
  finishedAt?: number;
  notice?: string;
  assignments: VentureAssignment[];
  signals: VentureSignal[];
  principles: VenturePrinciple[];
  cards: VentureIdea[];
}

export function isActiveVenture(meeting?: VentureMeeting) {
  return meeting?.status === 'running' || meeting?.status === 'stopping';
}

export function canJoinVenture(member: Member) {
  return !member.archivedAt && !member.dismissed && !member.teamRunId && !member.ventureMeetingId
    && !member.externalSession && !member.journey && !member.queuedMessages?.length
    && member.workLogs?.at(-1)?.status !== 'running' && (member.status === 'idle' || member.status === 'error')
    && (!(member.roleProfile || member.previousHandoff) || !!member.hasOnboarded);
}

export function ventureHeadquarters<T extends {name: string}>(departments: readonly T[]): T | undefined {
  const normalized = VENTURE_HQ.replace(/\s/g, '');
  const matching = departments.filter(department => department.name.replace(/\s/g, '').endsWith(normalized));
  return matching.find(department => department.name.replace(/\s/g, '') === normalized)
    || (matching.length === 1 ? matching[0] : undefined);
}

