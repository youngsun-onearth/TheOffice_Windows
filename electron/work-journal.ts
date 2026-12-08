import type { WorkLog, Message } from './types';
export function isUnreadWorkLog(log: WorkLog) {
  return log.status !== 'running' && (!log.readAt || log.readAt < (log.finishedAt || log.startedAt));
}
export function journalPrompt(log: WorkLog, messages: Message[]): string | undefined {
  if (typeof log.prompt === 'string') return log.prompt;
  return journalRequestMessage(log, messages)?.text;
}
export function journalRequestMessage(log: WorkLog, messages: Message[]): Message | undefined {
  // Old journals have only summaries. Recover only an unambiguous original
  // user message from this work's time range; never substitute a short summary.
  const matches = messages.filter(message => message.role === 'user' && !message.kind
    && message.at >= log.startedAt && (log.finishedAt === undefined || message.at <= log.finishedAt)
    && journalLine(message.text + (message.attachments?.length ? ` · 첨부 ${message.attachments.map(a=>a.name).join(', ')}` : '')) === log.request);
  return matches.length === 1 ? matches[0] : undefined;
}
export function journalLine(text: string, limit = 150) {
  const plain = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*`#>]/g, '').replace(/^\s*(?:[-+]|\d+[.)])\s*/, '').replace(/\s+/g, ' ').trim();
  return plain.length > limit ? plain.slice(0,limit-1) + '…' : plain;
}
export function journalResult(text: string): string[] {
  const lines = text.replace(/```[\s\S]*?```/g, '').split(/\n+/).map(s=>journalLine(s)).filter(Boolean);
  return [...new Set(lines)].slice(0,3);
}
export function finishJournal(log: WorkLog, answer: string, error?: string, compact = false) {
  log.finishedAt = Date.now();
  log.status = error ? (/중지|중단/.test(error) ? 'interrupted' : 'failed') : 'completed';
  log.items = error ? [journalLine(error)] : journalResult(answer);
  if (compact) log.items = log.items.slice(0, 2).map(item => journalLine(item, 100));
  if (!log.items.length) log.items = ['업무가 완료되었습니다. 별도 결과 응답은 없습니다.'];
}
