import { randomBytes } from "node:crypto";
import {
  appendFile,
  mkdir,
  readFile,
  rename,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";

import {
  resolveContainedExistingPath,
  resolveContainedNewPath,
} from "./path-security";

export type PersistedSessionState =
  | "archived"
  | "closed"
  | "open"
  | "suspended";

export interface SessionPersistenceInput {
  readonly projectRoot: string;
  readonly sessionId: string;
  readonly ticketId?: string;
  readonly memberId?: string;
  readonly runtimeId: string;
  readonly label: string;
  readonly command: string;
  readonly arguments: readonly string[];
  readonly workingDirectory: string;
  readonly columns: number;
  readonly rows: number;
  readonly envFiltered: Readonly<Record<string, string>>;
  readonly now?: () => Date;
}

interface SessionMeta {
  readonly protocolVersion: 1;
  readonly sessionId: string;
  readonly ticketId: string | null;
  readonly kind: "agent-shell" | "ticket-bound";
  readonly memberId: string | null;
  readonly runtimeId: string;
  readonly label: string;
  readonly command: string;
  readonly arguments: readonly string[];
  readonly started: string;
  readonly lastActiveAt: string;
  readonly closedAt: string | null;
  readonly exitCode: number | null;
  readonly exitSignal: string | null;
  readonly state: PersistedSessionState;
  readonly pinned: boolean;
}

interface SessionState {
  readonly protocolVersion: 1;
  readonly sessionId: string;
  readonly ticketId: string | null;
  readonly kind: "agent-shell" | "ticket-bound";
  readonly memberId: string | null;
  readonly runtimeId: string;
  readonly lastActiveAt: string;
  readonly workingDirectory: string;
  readonly columns: number;
  readonly rows: number;
  readonly envFiltered: Readonly<Record<string, string>>;
}

function assertSessionId(sessionId: string): void {
  if (
    !/^[A-Za-z0-9_.-]{1,128}$/.test(sessionId) ||
    sessionId === "." ||
    sessionId === ".."
  ) {
    throw new Error("INVALID_SESSION_ID");
  }
}

async function atomicJson(path: string, value: unknown): Promise<void> {
  const temporary = `${path}.${randomBytes(8).toString("hex")}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, {
    encoding: "utf8",
    flag: "wx",
  });
  await rename(temporary, path);
}

async function readJson<T>(path: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return undefined;
    }
    throw error;
  }
}

export class SessionPersistence {
  readonly #directory: string;
  readonly #metaPath: string;
  readonly #statePath: string;
  readonly #eventsPath: string;
  readonly #now: () => Date;
  #meta: SessionMeta;
  #state: SessionState;
  #queue = Promise.resolve();

  private constructor(
    directory: string,
    meta: SessionMeta,
    state: SessionState,
    now: () => Date,
  ) {
    this.#directory = directory;
    this.#metaPath = join(directory, "meta.json");
    this.#statePath = join(directory, "state.json");
    this.#eventsPath = join(directory, "events.ndjson");
    this.#meta = meta;
    this.#state = state;
    this.#now = now;
  }

  public static async open(
    input: SessionPersistenceInput,
  ): Promise<SessionPersistence> {
    assertSessionId(input.sessionId);
    const now = input.now ?? (() => new Date());
    const sessionSegments = [".kanban", "sessions", input.sessionId] as const;
    const intendedDirectory = await resolveContainedNewPath(
      input.projectRoot,
      sessionSegments,
    );
    await mkdir(intendedDirectory, { recursive: true });
    const directory = await resolveContainedExistingPath(
      input.projectRoot,
      sessionSegments,
    );
    const instant = now().toISOString();
    const previous = await readJson<SessionMeta>(join(directory, "meta.json"));
    const kind = input.ticketId === undefined ? "agent-shell" : "ticket-bound";
    const meta: SessionMeta = {
      protocolVersion: 1,
      sessionId: input.sessionId,
      ticketId: input.ticketId ?? null,
      kind,
      memberId: input.memberId ?? null,
      runtimeId: input.runtimeId,
      label: input.label,
      command: input.command,
      arguments: [...input.arguments],
      started: previous?.started ?? instant,
      lastActiveAt: instant,
      closedAt: null,
      exitCode: null,
      exitSignal: null,
      state: "open",
      pinned: previous?.pinned ?? false,
    };
    const state: SessionState = {
      protocolVersion: 1,
      sessionId: input.sessionId,
      ticketId: input.ticketId ?? null,
      kind,
      memberId: input.memberId ?? null,
      runtimeId: input.runtimeId,
      lastActiveAt: instant,
      workingDirectory: input.workingDirectory,
      columns: input.columns,
      rows: input.rows,
      envFiltered: input.envFiltered,
    };
    const persistence = new SessionPersistence(directory, meta, state, now);
    await Promise.all([
      atomicJson(persistence.#metaPath, meta),
      atomicJson(persistence.#statePath, state),
      appendFile(persistence.#eventsPath, "", { encoding: "utf8", flag: "a" }),
      appendFile(join(directory, "transcript.log"), "", {
        encoding: "utf8",
        flag: "a",
      }),
    ]);
    await persistence.#event(
      previous === undefined ? "session.opened" : "session.resumed",
    );
    return persistence;
  }

  public get directory(): string {
    return this.#directory;
  }

  public async resize(columns: number, rows: number): Promise<void> {
    await this.#enqueue(async () => {
      const lastActiveAt = this.#now().toISOString();
      this.#state = {
        ...this.#state,
        columns,
        rows,
        lastActiveAt,
      };
      this.#meta = { ...this.#meta, lastActiveAt };
      await Promise.all([
        atomicJson(this.#statePath, this.#state),
        atomicJson(this.#metaPath, this.#meta),
      ]);
    });
  }

  public async close(
    exitCode: number | null,
    exitSignal: string | null,
  ): Promise<void> {
    await this.#enqueue(async () => {
      if (this.#meta.state === "closed") {
        return;
      }
      const instant = this.#now().toISOString();
      this.#meta = {
        ...this.#meta,
        state: "closed",
        lastActiveAt: instant,
        closedAt: instant,
        exitCode,
        exitSignal,
      };
      await atomicJson(this.#metaPath, this.#meta);
      await this.#event("session.closed");
    });
  }

  async #event(action: string): Promise<void> {
    await appendFile(
      this.#eventsPath,
      `${JSON.stringify({
        protocolVersion: 1,
        action,
        at: this.#now().toISOString(),
      })}\n`,
      "utf8",
    );
  }

  async #enqueue(operation: () => Promise<void>): Promise<void> {
    const queued = this.#queue.catch(() => undefined).then(operation);
    this.#queue = queued;
    await queued;
  }
}
