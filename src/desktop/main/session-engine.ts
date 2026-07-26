import { randomBytes } from "node:crypto";
import { dirname } from "node:path";

import {
  buildLiveSessionEnvironment,
  filterEnvironmentForPersistence,
} from "./session-environment";
import { SessionPersistence } from "./session-persistence";
import { TranscriptStore } from "./transcript-store";

export interface Disposable {
  dispose(): void;
}

export interface PtyProcess {
  readonly pid: number;
  onData(listener: (data: string) => void): Disposable;
  onExit(
    listener: (exit: { readonly exitCode: number; readonly signal?: number }) => void,
  ): Disposable;
  write(data: string): void;
  resize(columns: number, rows: number): void;
  kill(signal?: string): void;
}

export interface PtySpawnOptions {
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
  readonly name: "xterm-256color";
  readonly cols: number;
  readonly rows: number;
}

export interface PtyFactory {
  spawn(
    executable: string,
    arguments_: readonly string[],
    options: PtySpawnOptions,
  ): PtyProcess;
}

export interface SessionProjectAuthority {
  readonly canonicalRoot: string;
  readonly projectId: string;
}

export interface LaunchIntent {
  readonly runtimeId: string;
  readonly memberId?: string;
  readonly ticketId?: string;
  readonly sessionId?: string;
  readonly columns?: number;
  readonly rows?: number;
  readonly operatorConfirmedPlainShell?: boolean;
  readonly runtimeGrant?: Readonly<{
    token: string;
    configurationHash: string;
  }>;
}

export interface AuthorizedRuntime {
  readonly executable: string;
  readonly arguments: readonly string[];
  readonly runtimeId: string;
}

export interface RuntimeAuthority {
  resolve(
    project: SessionProjectAuthority,
    intent: LaunchIntent,
  ): Promise<AuthorizedRuntime>;
}

export interface SessionHandle {
  readonly token: string;
}

export type TerminalState = "exited" | "failed" | "idle" | "running";

export type TerminalEvent =
  | Readonly<{
      protocolVersion: 1;
      seq: number;
      kind: "data";
      data: string;
    }>
  | Readonly<{
      protocolVersion: 1;
      seq: number;
      kind: "state";
      state: TerminalState;
    }>
  | Readonly<{
      protocolVersion: 1;
      seq: number;
      kind: "exit";
      exitCode: number | null;
      signal: string | null;
    }>;

export type TerminalSink = (event: TerminalEvent) => void;

export type SessionControl =
  | Readonly<{ type: "write"; data: string }>
  | Readonly<{ type: "inject"; text: string }>
  | Readonly<{ type: "resize"; columns: number; rows: number }>
  | Readonly<{ type: "kill" }>;

export type SessionOutcome<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{
      ok: false;
      error: Readonly<{
        code:
          | "INVALID_CONTROL"
          | "INVALID_LAUNCH"
          | "RUNTIME_NOT_AUTHORIZED"
          | "SESSION_LAUNCH_FAILED"
          | "UNKNOWN_SESSION";
      }>;
    }>;

export interface SessionSnapshot {
  readonly scrollback: string;
  readonly state: TerminalState;
}

export interface LaunchedSession {
  readonly handle: SessionHandle;
  readonly sessionId: string;
  readonly pid: number;
  readonly state: TerminalState;
}

export interface SessionAudit {
  record(entry: {
    readonly action: "terminal.inject";
    readonly sessionId: string;
    readonly length: number;
  }): Promise<void> | void;
}

export interface SessionEngineOptions {
  readonly ptyFactory: PtyFactory;
  readonly runtimeAuthority: RuntimeAuthority;
  readonly inheritedEnvironment?: Readonly<Record<string, string | undefined>>;
  readonly audit?: SessionAudit;
  readonly now?: () => Date;
}

interface SessionRecord {
  readonly handle: SessionHandle;
  readonly sessionId: string;
  readonly pty: PtyProcess;
  readonly sinks: Set<TerminalSink>;
  readonly persistence: SessionPersistence;
  readonly transcripts: TranscriptStore;
  readonly disposables: readonly Disposable[];
  state: TerminalState;
  seq: number;
  scrollback: string;
  closed: boolean;
}

const MAX_SCROLLBACK_CHARACTERS = 1024 * 1024;
const MAX_CONTROL_CHARACTERS = 64 * 1024;
const ID_PATTERN = /^[A-Za-z0-9_.-]{1,128}$/;

function clampDimension(value: number): number {
  if (!Number.isFinite(value)) {
    return 1;
  }
  return Math.min(1_000, Math.max(1, Math.floor(value)));
}

function validOptionalId(value: string | undefined): boolean {
  return value === undefined || ID_PATTERN.test(value);
}

function validateLaunch(intent: LaunchIntent): boolean {
  return (
    /^[a-z][a-z0-9_-]{0,63}$/.test(intent.runtimeId) &&
    validOptionalId(intent.memberId) &&
    validOptionalId(intent.ticketId) &&
    validOptionalId(intent.sessionId)
  );
}

function publicHandle(): SessionHandle {
  return Object.freeze({ token: randomBytes(32).toString("hex") });
}

function mintSessionId(): string {
  return `session_${Date.now().toString(36)}_${randomBytes(6).toString("hex")}`;
}

function failure<T>(
  code: Exclude<SessionOutcome<T>, { ok: true }>["error"]["code"],
): SessionOutcome<T> {
  return { ok: false, error: { code } };
}

export class SessionEngine {
  readonly #options: SessionEngineOptions;
  readonly #records = new Map<string, SessionRecord>();
  readonly #transcriptStores = new Map<string, TranscriptStore>();

  public constructor(options: SessionEngineOptions) {
    this.#options = options;
  }

  public async launch(
    project: SessionProjectAuthority,
    intent: LaunchIntent,
  ): Promise<SessionOutcome<LaunchedSession>> {
    if (!validateLaunch(intent)) {
      return failure("INVALID_LAUNCH");
    }

    let runtime: AuthorizedRuntime;
    try {
      runtime = await this.#options.runtimeAuthority.resolve(project, intent);
    } catch {
      return failure("RUNTIME_NOT_AUTHORIZED");
    }

    const sessionId = intent.sessionId ?? mintSessionId();
    const columns = clampDimension(intent.columns ?? 120);
    const rows = clampDimension(intent.rows ?? 36);
    const liveEnvironment = buildLiveSessionEnvironment(
      this.#options.inheritedEnvironment ?? process.env,
      {
        projectId: project.projectId,
        sessionId,
        ...(intent.memberId === undefined ? {} : { memberId: intent.memberId }),
        ...(intent.ticketId === undefined ? {} : { ticketId: intent.ticketId }),
        runtimeId: runtime.runtimeId,
      },
    );
    const persistedEnvironment =
      filterEnvironmentForPersistence(liveEnvironment).values;

    let persistence: SessionPersistence;
    try {
      persistence = await SessionPersistence.open({
        projectRoot: project.canonicalRoot,
        sessionId,
        runtimeId: runtime.runtimeId,
        label: runtime.runtimeId,
        command: runtime.executable,
        arguments: runtime.arguments,
        workingDirectory: project.canonicalRoot,
        columns,
        rows,
        envFiltered: persistedEnvironment,
        ...(intent.memberId === undefined ? {} : { memberId: intent.memberId }),
        ...(intent.ticketId === undefined ? {} : { ticketId: intent.ticketId }),
        ...(this.#options.now === undefined ? {} : { now: this.#options.now }),
      });
    } catch {
      return failure("SESSION_LAUNCH_FAILED");
    }

    const sessionsRoot = dirname(persistence.directory);
    let transcripts = this.#transcriptStores.get(sessionsRoot);
    if (transcripts === undefined) {
      transcripts = new TranscriptStore({ sessionsRoot });
      this.#transcriptStores.set(sessionsRoot, transcripts);
    }

    let pty: PtyProcess;
    try {
      pty = this.#options.ptyFactory.spawn(
        runtime.executable,
        runtime.arguments,
        {
          cwd: project.canonicalRoot,
          env: liveEnvironment,
          name: "xterm-256color",
          cols: columns,
          rows,
        },
      );
    } catch {
      await persistence.close(null, "spawn_failed");
      return failure("SESSION_LAUNCH_FAILED");
    }

    const handle = publicHandle();
    const record: SessionRecord = {
      handle,
      sessionId,
      pty,
      sinks: new Set(),
      persistence,
      transcripts,
      disposables: [],
      state: "idle",
      seq: 0,
      scrollback: "",
      closed: false,
    };
    const dataDisposable = pty.onData((data) => this.#onData(record, data));
    const exitDisposable = pty.onExit((exit) => {
      void this.#finish(record, exit.exitCode, exit.signal);
    });
    Object.assign(record, {
      disposables: Object.freeze([dataDisposable, exitDisposable]),
    });
    this.#records.set(handle.token, record);

    return {
      ok: true,
      value: Object.freeze({
        handle,
        sessionId,
        pid: pty.pid,
        state: record.state,
      }),
    };
  }

  public attach(
    handle: SessionHandle,
    sink: TerminalSink,
  ): SessionOutcome<SessionSnapshot> {
    const record = this.#record(handle);
    if (record === undefined) {
      return failure("UNKNOWN_SESSION");
    }
    record.sinks.add(sink);
    return {
      ok: true,
      value: Object.freeze({
        scrollback: record.scrollback,
        state: record.state,
      }),
    };
  }

  public detach(handle: SessionHandle, sink: TerminalSink): void {
    this.#record(handle)?.sinks.delete(sink);
  }

  public async control(
    handle: SessionHandle,
    action: SessionControl,
  ): Promise<SessionOutcome<void>> {
    const record = this.#record(handle);
    if (record === undefined) {
      return failure("UNKNOWN_SESSION");
    }
    if (record.closed) {
      return failure("INVALID_CONTROL");
    }

    if (action.type === "resize") {
      const columns = clampDimension(action.columns);
      const rows = clampDimension(action.rows);
      record.pty.resize(columns, rows);
      await record.persistence.resize(columns, rows);
      return { ok: true, value: undefined };
    }
    if (action.type === "kill") {
      record.pty.kill(process.platform === "win32" ? undefined : "SIGTERM");
      return { ok: true, value: undefined };
    }
    if (action.type === "write") {
      if (
        action.data.length === 0 ||
        action.data.length > MAX_CONTROL_CHARACTERS
      ) {
        return failure("INVALID_CONTROL");
      }
      record.pty.write(action.data);
      return { ok: true, value: undefined };
    }

    const text = action.text.replace(/[\r\n]+$/u, "");
    if (text.length === 0 || text.length > MAX_CONTROL_CHARACTERS) {
      return failure("INVALID_CONTROL");
    }
    record.pty.write(text);
    await this.#options.audit?.record({
      action: "terminal.inject",
      sessionId: record.sessionId,
      length: text.length,
    });
    return { ok: true, value: undefined };
  }

  public async shutdown(): Promise<void> {
    const records = [...this.#records.values()];
    for (const record of records) {
      if (!record.closed) {
        record.pty.kill(process.platform === "win32" ? undefined : "SIGTERM");
        await this.#finish(record, null, undefined);
      }
    }
    await Promise.all(
      [...this.#transcriptStores.values()].map(async (store) => store.close()),
    );
  }

  #record(handle: SessionHandle): SessionRecord | undefined {
    if (
      typeof handle !== "object" ||
      handle === null ||
      !/^[a-f0-9]{64}$/.test(handle.token)
    ) {
      return undefined;
    }
    return this.#records.get(handle.token);
  }

  #onData(record: SessionRecord, data: string): void {
    if (record.closed || data.length === 0) {
      return;
    }
    if (record.state === "idle") {
      record.state = "running";
      this.#dispatch(record, {
        protocolVersion: 1,
        seq: ++record.seq,
        kind: "state",
        state: "running",
      });
    }
    record.scrollback += data;
    if (record.scrollback.length > MAX_SCROLLBACK_CHARACTERS) {
      record.scrollback = record.scrollback.slice(-MAX_SCROLLBACK_CHARACTERS);
    }
    record.transcripts.append(record.sessionId, data);
    this.#dispatch(record, {
      protocolVersion: 1,
      seq: ++record.seq,
      kind: "data",
      data,
    });
  }

  #dispatch(record: SessionRecord, event: TerminalEvent): void {
    for (const sink of record.sinks) {
      try {
        sink(event);
      } catch {
        record.sinks.delete(sink);
      }
    }
  }

  async #finish(
    record: SessionRecord,
    exitCode: number | null,
    signal: number | undefined,
  ): Promise<void> {
    if (record.closed) {
      return;
    }
    record.closed = true;
    record.state =
      exitCode === 0 && (signal === undefined || signal === 0)
        ? "exited"
        : "failed";
    this.#dispatch(record, {
      protocolVersion: 1,
      seq: ++record.seq,
      kind: "exit",
      exitCode,
      signal: signal === undefined ? null : String(signal),
    });
    for (const disposable of record.disposables) {
      disposable.dispose();
    }
    await record.transcripts.flush(record.sessionId);
    await record.persistence.close(
      exitCode,
      signal === undefined ? null : String(signal),
    );
  }
}
