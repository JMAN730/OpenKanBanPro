import { join } from "node:path";

import { readUtf8Bounded } from "../filesystem/read-bounded";
import { assertBoundedJsonValue } from "../formats/safe-data";
import { hashBytes } from "../formats/ticket-codec";
import { LIMITS } from "../model/limits";
import type { JsonValue, SessionMetadata } from "../model/types";

export interface SessionDocuments {
  readonly meta: Record<string, JsonValue>;
  readonly state: Record<string, JsonValue>;
  readonly metaSource: string;
  readonly stateSource: string;
  readonly metaHash: string;
  readonly stateHash: string;
}

export function validateSessionId(value: string): boolean {
  return /^[A-Za-z0-9_.-]{1,128}$/u.test(value);
}

export function sessionRelativeRoot(sessionId: string): string {
  return `.kanban/sessions/${sessionId}`;
}

function decodeObject(source: string): Record<string, JsonValue> {
  const value: unknown = JSON.parse(source);
  assertBoundedJsonValue(value);
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("SESSION_INVALID");
  }
  return value;
}

export async function readSessionDocuments(
  projectRoot: string,
  sessionId: string,
): Promise<SessionDocuments | null> {
  const root = sessionRelativeRoot(sessionId);
  let metaSource: string;
  try {
    metaSource = await readUtf8Bounded(
      join(projectRoot, root, "meta.json"),
      LIMITS.metadataBytes,
    );
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return null;
    }
    throw error;
  }
  const stateSource = await readUtf8Bounded(
    join(projectRoot, root, "state.json"),
    LIMITS.metadataBytes,
  );
  const meta = decodeObject(metaSource);
  const state = decodeObject(stateSource);
  if (
    meta["protocolVersion"] !== 1 ||
    state["protocolVersion"] !== 1 ||
    meta["sessionId"] !== sessionId ||
    state["sessionId"] !== sessionId
  ) {
    throw new Error("SESSION_INVALID");
  }
  return {
    meta,
    state,
    metaSource,
    stateSource,
    metaHash: hashBytes(metaSource),
    stateHash: hashBytes(stateSource),
  };
}

export function encodeSessionDocument(
  value: Readonly<Record<string, JsonValue>>,
): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export function summarizeSession(
  meta: Readonly<Record<string, JsonValue>>,
): SessionMetadata {
  const sessionId = meta["sessionId"];
  const kind = meta["kind"];
  const lastActivityAt = meta["lastActivityAt"];
  const state = meta["state"];
  if (
    typeof sessionId !== "string" ||
    (kind !== "ticket-bound" && kind !== "agent-shell") ||
    typeof lastActivityAt !== "string" ||
    (state !== "open" &&
      state !== "closed" &&
      state !== "suspended" &&
      state !== "archived")
  ) {
    throw new Error("SESSION_INVALID");
  }
  const known = new Set([
    "protocolVersion",
    "sessionId",
    "ticketId",
    "kind",
    "projectId",
    "memberId",
    "runtimeId",
    "profileId",
    "label",
    "command",
    "args",
    "startedAt",
    "lastActivityAt",
    "closedAt",
    "exitCode",
    "exitSignal",
    "state",
    "pinned",
  ]);
  const extensions: Record<string, JsonValue> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (!known.has(key)) {
      extensions[key] = value;
    }
  }
  return {
    sessionId,
    ticketId: typeof meta["ticketId"] === "string" ? meta["ticketId"] : null,
    kind,
    memberId: typeof meta["memberId"] === "string" ? meta["memberId"] : null,
    runtimeId:
      typeof meta["runtimeId"] === "string" ? meta["runtimeId"] : null,
    lastActivityAt,
    state,
    pinned: meta["pinned"] === true,
    extensions,
  };
}

