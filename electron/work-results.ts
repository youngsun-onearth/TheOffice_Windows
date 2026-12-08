import type { Member, WorkResult } from './types';

const attentionPatterns = [
  /미완료|미검증/,
  /(?:검증|진행|접근)\s*(?:이\s*)?(?:불가|차단)/,
  /(?:확인|조치|검토)(?:이|가)?\s*필요(?!하지|\s*(?:가\s*)?없)/,
  /(?:남은|미해결)\s*(?:문제|항목|작업)\s*[:：]\s*(?!없|해당\s*없|추가\s*없)\S/,
  /(?:업무|작업)(?:이|을|은|\s)*중단/,
  /(?:업무|작업|검증)(?:을|이|은|\s)*보류/,
  /(?:검사|테스트|빌드|검증)(?:이|가|은|는)?\s*실패(?!\s*(?:없이|없|하지))/,
  /\b(?:blocked|unverified|incomplete|needs attention)\b/i,
];

// Only explicit unresolved outcomes in the final report raise an attention marker.
// Tool output and progress messages never pass through this classifier.
export function needsWorkAttention(answer: string): boolean {
  const text = answer.replace(/```[\s\S]*?```/g, '').replace(/[*`]/g, '')
    .replace(/(?:미완료|미검증|확인\s*필요|남은\s*문제|차단|오류|중단)(?:\s*(?:항목|사항|문제|작업|상태))?\s*(?:은|는|이|가)?\s*(?:없\S*|해결\S*|해소\S*)/g, '')
    .replace(/(?:no|without)\s+(?:remaining\s+)?(?:issues|errors|blockers|unverified\s+items)/gi, '');
  return attentionPatterns.some(pattern => pattern.test(text));
}

export function pendingWorkResult(member: Member): WorkResult['kind'] | undefined {
  const results = member.workResults || [];
  if (results.some(result => result.kind === 'attention')) return 'attention';
  return results.length ? 'completed' : undefined;
}

export function departmentWorkCounts(members: Member[]) {
  return members.reduce((counts, member) => {
    if (['working', 'handoff', 'onboarding', 'approval', 'question'].includes(member.status)) counts.running++;
    const result = pendingWorkResult(member);
    if (result === 'completed') counts.completed++;
    if (result === 'attention') counts.attention++;
    return counts;
  }, { running: 0, completed: 0, attention: 0 });
}
