import { appendFileSync, existsSync, lstatSync, renameSync, unlinkSync } from 'node:fs';
import path from 'node:path';

// Deliberately excludes request/response bodies, prompts, auth and usage data.
export function writeConnectionDiagnostic(dataDir: string, value: Record<string, unknown>) {
  const file = path.join(dataDir, 'connection-diagnostics.jsonl');
  const previous = file + '.1';
  try {
    for (const candidate of [file, previous]) {
      try {
        const stat = lstatSync(candidate);
        if (!stat.isFile() || stat.isSymbolicLink()) return;
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return; }
    }
    if (existsSync(file) && lstatSync(file).size >= 1024 * 1024) {
      if (existsSync(previous)) unlinkSync(previous);
      renameSync(file, previous);
    }
    const record: Record<string, unknown> = {at: new Date().toISOString(), appPid: process.pid};
    for (const field of ['event', 'method', 'status', 'errorType', 'appVersion']) {
      if (typeof value[field] === 'string' && /^[a-zA-Z0-9_./-]{1,90}$/.test(value[field] as string)) record[field] = value[field];
    }
    if (typeof value.threadId === 'string' && /^[a-zA-Z0-9-]{1,80}$/.test(value.threadId)) record.threadId = value.threadId;
    for (const field of ['requestId', 'elapsedMs', 'attempt', 'errorCode', 'serverPid']) {
      if (typeof value[field] === 'number' && Number.isFinite(value[field])) record[field] = value[field];
    }
    appendFileSync(file, JSON.stringify(record) + '\n', {mode: 0o600});
  } catch { /* Diagnostic I/O must never block or fail a user's task. */ }
}
