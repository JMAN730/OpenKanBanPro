import { readFile, readdir, stat } from "node:fs/promises";
import { z } from "zod";

import type { SessionProjectAuthority } from "./session-engine";
import { resolveContainedExistingPath } from "./path-security";

const sessionIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_.-]{1,128}$/)
  .refine((value) => value !== "." && value !== "..");

const sessionMetaSchema = z
  .object({
    protocolVersion: z.literal(1),
    sessionId: sessionIdSchema,
    state: z.enum(["open", "closed", "suspended", "archived"]),
    ticketId: z.string().max(128).nullable().optional(),
    memberId: z.string().max(128).nullable().optional(),
    runtimeId: z.string().max(64),
    lastActiveAt: z.iso.datetime(),
  })
  .passthrough();

export interface LeaseInspector {
  hasLiveLease(sessionId: string): Promise<boolean>;
}

export interface RecoverableSession {
  readonly sessionId: string;
  readonly ticketId: string | null;
  readonly memberId: string | null;
  readonly runtimeId: string;
  readonly lastActiveAt: string;
}

const MAX_SESSION_RECORDS = 10_000;
const MAX_META_BYTES = 16 * 1024 * 1024;

export async function discoverRecoverableSessions(
  project: SessionProjectAuthority,
  leases: LeaseInspector,
): Promise<readonly RecoverableSession[]> {
  let sessionsRoot: string;
  try {
    sessionsRoot = await resolveContainedExistingPath(project.canonicalRoot, [
      ".kanban",
      "sessions",
    ]);
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return [];
    }
    throw error;
  }

  const entries = (await readdir(sessionsRoot, { withFileTypes: true })).slice(
    0,
    MAX_SESSION_RECORDS,
  );
  const recoverable: RecoverableSession[] = [];
  for (const entry of entries) {
    if (
      !entry.isDirectory() ||
      entry.isSymbolicLink() ||
      !sessionIdSchema.safeParse(entry.name).success
    ) {
      continue;
    }
    try {
      const metaPath = await resolveContainedExistingPath(
        project.canonicalRoot,
        [".kanban", "sessions", entry.name, "meta.json"],
      );
      if ((await stat(metaPath)).size > MAX_META_BYTES) {
        continue;
      }
      const parsed = sessionMetaSchema.safeParse(
        JSON.parse(await readFile(metaPath, "utf8")),
      );
      if (
        !parsed.success ||
        parsed.data.sessionId !== entry.name ||
        parsed.data.state !== "open" ||
        (await leases.hasLiveLease(entry.name))
      ) {
        continue;
      }
      recoverable.push({
        sessionId: entry.name,
        ticketId: parsed.data.ticketId ?? null,
        memberId: parsed.data.memberId ?? null,
        runtimeId: parsed.data.runtimeId,
        lastActiveAt: parsed.data.lastActiveAt,
      });
    } catch {
      // Machine-local malformed Session state is isolated and never canonical.
    }
  }
  return recoverable.sort((left, right) =>
    right.lastActiveAt.localeCompare(left.lastActiveAt),
  );
}
