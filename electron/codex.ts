import {
  spawn,
  type ChildProcessWithoutNullStreams,
  execFile,
} from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { windowsCodexCandidates, windowsCodexExtensionCandidates } from "./windows-codex";

export interface CodexTransport extends EventEmitter {
  request(method: string, params: unknown, options?: CodexRequestOptions): Promise<any>;
  respond(id: number | string, result: unknown): void;
}
export interface CodexRequestOptions {
  timeoutMs?: number;
  // Cancels local routing. Session recovery confirms server-side unload separately.
  signal?: AbortSignal;
}
export class CodexRequestTimeout extends Error {
  constructor(readonly method: string) {
    super(`${method} 요청 시간이 초과되었습니다.`);
  }
}
export class CodexRpcError extends Error {
  constructor(message: string, readonly code?: number) { super(message); }
}

export async function findCodex(preferred?: string): Promise<string> {
  const isFile = (file: string) => statSync(file, { throwIfNoEntry: false })?.isFile();
  if (process.platform === "win32") {
    const explicit = preferred || process.env.CODEX_CLI_PATH;
    if (explicit && existsSync(explicit)) {
      if (!path.isAbsolute(explicit) || path.extname(explicit).toLowerCase() !== ".exe" || !isFile(explicit))
        throw new Error("Windows에서는 명령 래퍼 대신 Codex의 codex.exe 파일을 선택해 주세요.");
      return explicit;
    }
    for (const candidate of windowsCodexCandidates(process.env, homedir(), process.arch))
      if (existsSync(candidate) && isFile(candidate)) return candidate;
    for (const candidate of windowsCodexExtensionCandidates(homedir(), process.arch))
      if (existsSync(candidate) && isFile(candidate)) return candidate;
    throw new Error("Codex CLI를 찾을 수 없습니다. 연결 및 설정에서 codex.exe를 선택해 주세요.");
  }
  for (const candidate of [preferred, process.env.CODEX_CLI_PATH])
    if (candidate && path.isAbsolute(candidate) && existsSync(candidate) && isFile(candidate)) return candidate;
  const fromPath = await new Promise<string>((resolve) => {
    execFile(
      "/bin/zsh",
      ["-lc", "command -v codex"],
      { timeout: 5000 },
      (_e, out) => resolve(out.trim()),
    );
  });
  if (fromPath && existsSync(fromPath)) return fromPath;
  for (const p of [
    "/opt/homebrew/bin/codex",
    "/usr/local/bin/codex",
    path.join(homedir(), ".npm-global/bin/codex"),
    path.join(homedir(), ".local/bin/codex"),
  ])
    if (existsSync(p)) return p;
  for (const root of [
    path.join(homedir(), ".vscode/extensions"),
    path.join(homedir(), ".cursor/extensions"),
  ]) {
    if (!existsSync(root)) continue;
    for (const dir of readdirSync(root)
      .filter((d) => d.startsWith("openai.chatgpt-"))
      .sort()
      .reverse()) {
      const p = path.join(
        root,
        dir,
        "bin",
        process.arch === "arm64" ? "macos-aarch64" : "macos-x86_64",
        "codex",
      );
      if (existsSync(p)) return p;
    }
  }
  throw new Error(
    "Codex CLI를 찾을 수 없습니다. 설정에서 Codex 실행 파일을 선택해 주세요.",
  );
}

export class CodexClient extends EventEmitter implements CodexTransport {
  private child?: ChildProcessWithoutNullStreams;
  private seq = 0;
  private pending = new Map<
    number,
    {
      resolve: (v: any) => void;
      reject: (e: Error) => void;
      cleanup: () => void;
    }
  >();
  private diagnostics = "";
  async start(binary: string, args = ["app-server", "--listen", "stdio://"]) {
    this.diagnostics = "";
    const shellPath = process.platform === "darwin" ? await new Promise<string>((resolve) =>
      execFile(
        "/bin/zsh",
        ["-lc", 'print -r -- "$PATH"'],
        { timeout: 5000 },
        (_e, out) => resolve(out.trim()),
      ),
    ) : undefined;
    const child = spawn(binary, args, {
      env: {
        ...process.env,
        ...(shellPath ? { PATH: shellPath } : {}),
        NO_COLOR: "1",
      },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.child = child;
    this.emit('connection-diagnostic', {event: 'server-start', serverPid: child.pid, appVersion: require('../package.json').version});
    child.stdin.on("error", () => {});
    child.stderr.on("data", (b) => {
      this.diagnostics = (this.diagnostics + b.toString()).slice(-2000);
    });
    createInterface({ input: child.stdout }).on("line", (line) => {
      let msg: any;
      try {
        msg = JSON.parse(line);
      } catch {
        return;
      }
      if (msg.method)
        this.emit(msg.id !== undefined ? "request" : "notification", msg);
      else {
        const p = this.pending.get(msg.id);
        if (!p) return;
        p.cleanup();
        this.pending.delete(msg.id);
        if (msg.error)
          p.reject(new CodexRpcError(msg.error.message || JSON.stringify(msg.error), msg.error.code));
        else p.resolve(msg.result);
      }
    });
    const fail = (error: Error) => {
      if (this.child !== child) return;
      this.child = undefined;
      for (const p of this.pending.values()) {
        p.cleanup();
        p.reject(error);
      }
      this.pending.clear();
      this.emit("disconnected", error);
    };
    child.on("error", fail);
    child.on("exit", (code) =>
      fail(
        new Error(
          `Codex 연결이 종료되었습니다 (${code}). ${this.diagnostics.slice(-400)}`,
        ),
      ),
    );
    await this.request("initialize", {
      clientInfo: {
        name: "pixel_office",
        title: "Pixel Office",
        version: require("../package.json").version,
      },
      capabilities: { experimentalApi: true },
    });
    this.write({ method: "initialized", params: {} });
  }
  private write(value: unknown) {
    if (!this.child?.stdin.writable)
      throw new Error(
        "Codex가 연결되어 있지 않습니다. 설정에서 다시 연결해 주세요.",
      );
    this.child.stdin.write(JSON.stringify(value) + "\n");
  }
  request(method: string, params: unknown, options: CodexRequestOptions = {}): Promise<any> {
    return new Promise((resolve, reject) => {
      if (options.signal?.aborted) { reject(options.signal.reason); return; }
      const id = ++this.seq;
      const startedAt = Date.now();
      const diagnostic = (event: string, error?: Error) => {
        if (!['initialize','thread/start','thread/resume','thread/read','thread/unsubscribe','turn/start'].includes(method)) return;
        this.emit('connection-diagnostic', {event, method, requestId: id, threadId: (params as {threadId?: string})?.threadId,
          elapsedMs: Date.now() - startedAt, errorType: error?.constructor.name,
          errorCode: error instanceof CodexRpcError ? error.code : undefined});
      };
      diagnostic('rpc-start');
      const abort = () => {
        this.pending.delete(id);
        cleanup();
        diagnostic('rpc-aborted');
        reject(options.signal?.reason || new Error("요청을 중지했습니다."));
      };
      const timeoutMs = options.timeoutMs ?? 60000;
      const timer = timeoutMs > 0 ? setTimeout(() => {
        this.pending.delete(id);
        cleanup();
        diagnostic('rpc-timeout');
        reject(new CodexRequestTimeout(method));
      }, timeoutMs) : undefined;
      const cleanup = () => {
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", abort);
      };
      options.signal?.addEventListener("abort", abort, { once: true });
      this.pending.set(id, {
        resolve: result => {diagnostic('rpc-reply'); resolve(result);},
        reject: error => {diagnostic('rpc-error', error); reject(error);}, cleanup,
      });
      try {
        this.write({ id, method, params });
      } catch (e) {
        cleanup();
        this.pending.delete(id);
        diagnostic('rpc-write-failed', e as Error);
        reject(e);
      }
    });
  }
  respond(id: number | string, result: unknown) {
    this.write({ id, result });
  }
  stop() {
    const child = this.child;
    this.child = undefined;
    child?.kill();
    for (const p of this.pending.values()) {
      p.cleanup();
      p.reject(new Error("연결 종료"));
    }
    this.pending.clear();
  }
}
