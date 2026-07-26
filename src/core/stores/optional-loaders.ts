import { appendFile, lstat, readdir } from "node:fs/promises";
import { join, parse } from "node:path";

import { parseDocument } from "yaml";

import { assertAuthoritativePath } from "../filesystem/path-policy";
import { readUtf8Bounded } from "../filesystem/read-bounded";
import { hashBytes } from "../formats/ticket-codec";
import {
  parseSafeYamlMapping,
  splitMarkdownFrontmatter,
} from "../formats/safe-yaml";
import { decodeMember } from "../formats/member-codec";
import { assertBoundedJsonValue, takeExtensions } from "../formats/safe-data";
import { LIMITS } from "../model/limits";
import type {
  ActivityEntry,
  AgentsRegistry,
  CommentRecord,
  ConflictSummary,
  JsonValue,
  Lease,
  Machine,
  Member,
  ProjectDiagnostic,
  SessionMetadata,
  Ticket,
} from "../model/types";

interface OptionalLoadResult {
  readonly comments: CommentRecord[];
  readonly activity: ActivityEntry[];
  readonly members: Member[];
  readonly sessions: SessionMetadata[];
  readonly leases: Lease[];
  readonly conflicts: ConflictSummary[];
  readonly machines: Machine[];
  readonly agents: AgentsRegistry;
  readonly diagnostics: ProjectDiagnostic[];
}

function optionalDiagnostic(
  code: string,
  relativePath: string,
  action: string,
  classification: ProjectDiagnostic["classification"] = "corrupt",
): ProjectDiagnostic {
  return {
    code,
    severity: "warning",
    classification,
    relativePath,
    action,
    mutationAllowed: true,
  };
}

async function listFiles(
  root: string,
  directory: string,
  suffix: string,
): Promise<string[]> {
  const absolute = join(root, directory);
  await assertAuthoritativePath(root, absolute, true);
  try {
    const entries = await readdir(absolute, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(suffix))
      .map((entry) => entry.name)
      .sort((left, right) => left.localeCompare(right));
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return [];
    }
    throw error;
  }
}

async function loadCommentsAndActivity(
  root: string,
  tickets: readonly Ticket[],
): Promise<{
  comments: CommentRecord[];
  activity: ActivityEntry[];
  diagnostics: ProjectDiagnostic[];
}> {
  const comments: CommentRecord[] = [];
  const activity: ActivityEntry[] = [];
  const diagnostics: ProjectDiagnostic[] = [];
  for (const ticket of tickets) {
    const directory = join(root, "attachments", ticket.id);
    await assertAuthoritativePath(root, directory, true);
    const commentsPath = join(directory, "comments.json");
    try {
      await assertAuthoritativePath(root, commentsPath);
      const source = await readUtf8Bounded(commentsPath, LIMITS.commentsBytes);
      const value: unknown = JSON.parse(source);
      assertBoundedJsonValue(value);
      if (!Array.isArray(value)) {
        throw new TypeError("comments-not-array");
      }
      const records: Array<Readonly<Record<string, JsonValue>>> = [];
      for (const entry of value) {
        if (
          entry === null ||
          typeof entry !== "object" ||
          Array.isArray(entry)
        ) {
          throw new TypeError("comment-not-object");
        }
        records.push(entry);
      }
      comments.push({ ticketId: ticket.id, available: true, records });
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        // Missing comments are the empty collection and need no write gate.
      } else {
        comments.push({ ticketId: ticket.id, available: false, records: [] });
        diagnostics.push(
          optionalDiagnostic(
            "COMMENTS_UNAVAILABLE",
            `attachments/${ticket.id}/comments.json`,
            "Projected comments as unavailable without replacing source bytes.",
          ),
        );
      }
    }

    const activityPath = join(directory, "activity.jsonl");
    try {
      await assertAuthoritativePath(root, activityPath);
      const metadata = await lstat(activityPath);
      if (!metadata.isFile()) {
        throw new TypeError("activity-not-file");
      }
      const source = await readUtf8Bounded(
        activityPath,
        Math.max(metadata.size, 1),
      );
      for (const [index, line] of source.split(/\r?\n/u).entries()) {
        if (line.trim() === "") {
          continue;
        }
        if (Buffer.byteLength(line, "utf8") > LIMITS.jsonlLineBytes) {
          diagnostics.push(
            optionalDiagnostic(
              "ACTIVITY_LINE_LIMIT",
              `attachments/${ticket.id}/activity.jsonl`,
              "Skipped one over-limit Activity Entry.",
              "limit",
            ),
          );
          continue;
        }
        try {
          const value: unknown = JSON.parse(line);
          assertBoundedJsonValue(value);
          if (
            value === null ||
            typeof value !== "object" ||
            Array.isArray(value)
          ) {
            throw new TypeError("activity-not-object");
          }
          const row = value as Record<string, JsonValue>;
          if (
            typeof row["timestamp"] !== "string" ||
            typeof row["action"] !== "string"
          ) {
            throw new TypeError("activity-fields");
          }
          activity.push({
            ticketId: ticket.id,
            timestamp: row["timestamp"],
            action: row["action"],
            ...(typeof row["field"] === "string" || row["field"] === null
              ? { field: row["field"] }
              : {}),
            data: row,
          });
        } catch {
          diagnostics.push({
            ...optionalDiagnostic(
              "ACTIVITY_LINE_INVALID",
              `attachments/${ticket.id}/activity.jsonl`,
              "Skipped one malformed Activity Entry.",
            ),
            field: `line:${String(index + 1)}`,
          });
        }
      }
    } catch (error) {
      if (
        !(
          error instanceof Error &&
          "code" in error &&
          error.code === "ENOENT"
        )
      ) {
        diagnostics.push(
          optionalDiagnostic(
            "ACTIVITY_UNAVAILABLE",
            `attachments/${ticket.id}/activity.jsonl`,
            "Left Activity Entries unavailable without replacing source bytes.",
          ),
        );
      }
    }
  }
  activity.sort((left, right) =>
    right.timestamp.localeCompare(left.timestamp),
  );
  return {
    comments,
    activity: activity.slice(0, LIMITS.activityEntries),
    diagnostics,
  };
}

export async function loadMembers(root: string): Promise<{
  members: Member[];
  diagnostics: ProjectDiagnostic[];
}> {
  const directory = ".kanban/team/members";
  const files = await listFiles(root, directory, ".md");
  const members = new Map<string, Member>();
  const diagnostics: ProjectDiagnostic[] = [];
  for (const filename of files) {
    const relativePath = `${directory}/${filename}`;
    try {
      const source = await readUtf8Bounded(
        join(root, directory, filename),
        LIMITS.metadataBytes,
      );
      const stem = parse(filename).name;
      if (members.has(stem)) {
        diagnostics.push(
          optionalDiagnostic(
            "MEMBER_DUPLICATE",
            relativePath,
            "Kept the first valid Member with this identity.",
          ),
        );
        continue;
      }
      members.set(stem, decodeMember(source, stem));
    } catch {
      diagnostics.push(
        optionalDiagnostic(
          "MEMBER_INVALID",
          relativePath,
          "Excluded an invalid Member while preserving its source.",
        ),
      );
    }
  }

  for (const member of [...members.values()]) {
    if (member.reportsTo !== undefined && !members.has(member.reportsTo)) {
      const { reportsTo, ...rest } = member;
      void reportsTo;
      members.set(member.id, rest);
      diagnostics.push(
        optionalDiagnostic(
          "MEMBER_MANAGER_DANGLING",
          `${directory}/${member.id}.md`,
          "Promoted a Member with a missing manager to a root in memory.",
        ),
      );
    }
  }

  const cyclic = new Set<string>();
  for (const start of members.keys()) {
    const chain: string[] = [];
    const positions = new Map<string, number>();
    let cursor: string | undefined = start;
    while (cursor !== undefined) {
      const position = positions.get(cursor);
      if (position !== undefined) {
        for (const id of chain.slice(position)) {
          cyclic.add(id);
        }
        break;
      }
      positions.set(cursor, chain.length);
      chain.push(cursor);
      cursor = members.get(cursor)?.reportsTo;
    }
  }
  for (const id of cyclic) {
    members.delete(id);
    diagnostics.push(
      optionalDiagnostic(
        "MEMBER_CYCLE",
        `${directory}/${id}.md`,
        "Excluded a cyclic Member from the normalized hierarchy.",
      ),
    );
  }

  const ordered: Member[] = [];
  const emitted = new Set<string>();
  while (ordered.length < members.size) {
    const candidates = [...members.values()]
      .filter(
        (member) =>
          !emitted.has(member.id) &&
          (member.reportsTo === undefined || emitted.has(member.reportsTo)),
      )
      .sort((left, right) => left.id.localeCompare(right.id));
    if (candidates.length === 0) {
      break;
    }
    for (const member of candidates) {
      ordered.push(member);
      emitted.add(member.id);
    }
  }
  return { members: ordered, diagnostics };
}

export async function loadSessions(root: string): Promise<{
  sessions: SessionMetadata[];
  diagnostics: ProjectDiagnostic[];
}> {
  const directory = join(root, ".kanban", "sessions");
  await assertAuthoritativePath(root, directory, true);
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return { sessions: [], diagnostics: [] };
    }
    throw error;
  }
  const sessions: SessionMetadata[] = [];
  const diagnostics: ProjectDiagnostic[] = [];
  const known = new Set([
    "protocolVersion",
    "sessionId",
    "ticketId",
    "kind",
    "memberId",
    "runtimeId",
    "lastActivityAt",
    "startedAt",
    "state",
    "pinned",
    "command",
    "args",
    "label",
    "closedAt",
    "exitCode",
    "exitSignal",
    "projectId",
    "profileId",
  ]);
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === "_archive") {
      continue;
    }
    const relativePath = `.kanban/sessions/${entry.name}/meta.json`;
    try {
      const source = await readUtf8Bounded(
        join(root, relativePath),
        LIMITS.metadataBytes,
      );
      const value: unknown = JSON.parse(source);
      assertBoundedJsonValue(value);
      if (
        value === null ||
        typeof value !== "object" ||
        Array.isArray(value)
      ) {
        throw new TypeError("session-not-object");
      }
      const row = value as Record<string, unknown>;
      if (
        row["protocolVersion"] !== 1 ||
        row["sessionId"] !== entry.name ||
        (row["kind"] !== "ticket-bound" && row["kind"] !== "agent-shell") ||
        typeof row["lastActivityAt"] !== "string" ||
        (row["state"] !== "open" &&
          row["state"] !== "closed" &&
          row["state"] !== "suspended" &&
          row["state"] !== "archived")
      ) {
        throw new TypeError("session-schema");
      }
      sessions.push({
        sessionId: entry.name,
        ticketId:
          typeof row["ticketId"] === "string" ? row["ticketId"] : null,
        kind: row["kind"],
        memberId:
          typeof row["memberId"] === "string" ? row["memberId"] : null,
        runtimeId:
          typeof row["runtimeId"] === "string" ? row["runtimeId"] : null,
        lastActivityAt: row["lastActivityAt"],
        state: row["state"],
        pinned: row["pinned"] === true,
        extensions: takeExtensions(
          row,
          known,
        ),
      });
    } catch {
      diagnostics.push(
        optionalDiagnostic(
          "SESSION_INVALID",
          relativePath,
          "Skipped malformed machine-local Session metadata.",
        ),
      );
    }
  }
  sessions.sort((left, right) =>
    right.lastActivityAt.localeCompare(left.lastActivityAt),
  );
  return { sessions, diagnostics };
}

export async function loadLeases(root: string): Promise<{
  leases: Lease[];
  diagnostics: ProjectDiagnostic[];
}> {
  const directory = ".kanban/leases";
  const files = await listFiles(root, directory, ".json");
  const leases: Lease[] = [];
  const diagnostics: ProjectDiagnostic[] = [];
  for (const filename of files) {
    const relativePath = `${directory}/${filename}`;
    try {
      const source = await readUtf8Bounded(
        join(root, relativePath),
        LIMITS.metadataBytes,
      );
      const value: unknown = JSON.parse(source);
      assertBoundedJsonValue(value);
      if (
        value === null ||
        typeof value !== "object" ||
        Array.isArray(value)
      ) {
        throw new TypeError("lease-not-object");
      }
      const row = value as Record<string, unknown>;
      const holder = row["holder"];
      if (
        typeof row["resource"] !== "string" ||
        typeof row["acquiredAt"] !== "string" ||
        typeof row["expiresAt"] !== "string" ||
        typeof row["ttlSeconds"] !== "number" ||
        holder === null ||
        typeof holder !== "object" ||
        Array.isArray(holder) ||
        typeof (holder as Record<string, unknown>)["machineId"] !== "string"
      ) {
        throw new TypeError("lease-schema");
      }
      const holderRow = holder as Record<string, unknown>;
      leases.push({
        resource: row["resource"],
        holder: {
          machineId: holderRow["machineId"] as string,
          ...(typeof holderRow["memberId"] === "string"
            ? { memberId: holderRow["memberId"] }
            : {}),
          ...(typeof holderRow["sessionId"] === "string"
            ? { sessionId: holderRow["sessionId"] }
            : {}),
        },
        acquiredAt: row["acquiredAt"],
        expiresAt: row["expiresAt"],
        ttlSeconds: row["ttlSeconds"],
      });
    } catch {
      diagnostics.push(
        optionalDiagnostic(
          "LEASE_INVALID",
          relativePath,
          "Skipped malformed machine-local Lease metadata.",
        ),
      );
    }
  }
  return { leases, diagnostics };
}

async function loadConflicts(root: string): Promise<{
  conflicts: ConflictSummary[];
  diagnostics: ProjectDiagnostic[];
}> {
  const directory = ".kanban/conflicts";
  const files = await listFiles(root, directory, ".md");
  const conflicts: ConflictSummary[] = [];
  const diagnostics: ProjectDiagnostic[] = [];
  for (const filename of files) {
    const relativePath = `${directory}/${filename}`;
    try {
      const source = await readUtf8Bounded(
        join(root, relativePath),
        LIMITS.metadataBytes,
      );
      const row = parseSafeYamlMapping(
        splitMarkdownFrontmatter(source).frontmatter,
      );
      if (
        typeof row["id"] !== "string" ||
        row["id"] !== parse(filename).name ||
        typeof row["ticketId"] !== "string" ||
        typeof row["detectedAt"] !== "string" ||
        typeof row["localHash"] !== "string" ||
        typeof row["remoteHash"] !== "string"
      ) {
        throw new TypeError("conflict-schema");
      }
      assertBoundedJsonValue(row["resolution"]);
      conflicts.push({
        id: row["id"],
        ticketId: row["ticketId"],
        detectedAt: row["detectedAt"],
        localHash: row["localHash"],
        remoteHash: row["remoteHash"],
        resolution: row["resolution"],
      });
    } catch {
      diagnostics.push(
        optionalDiagnostic(
          "CONFLICT_INVALID",
          relativePath,
          "Skipped malformed Conflict metadata while preserving its source.",
        ),
      );
    }
  }
  return { conflicts, diagnostics };
}

async function loadMachines(root: string): Promise<{
  machines: Machine[];
  diagnostics: ProjectDiagnostic[];
}> {
  const directory = ".kanban/machines";
  const files = await listFiles(root, directory, ".json");
  const machines: Machine[] = [];
  const diagnostics: ProjectDiagnostic[] = [];
  for (const filename of files) {
    const relativePath = `${directory}/${filename}`;
    try {
      const source = await readUtf8Bounded(
        join(root, relativePath),
        LIMITS.metadataBytes,
      );
      const value: unknown = JSON.parse(source);
      assertBoundedJsonValue(value);
      if (
        value === null ||
        typeof value !== "object" ||
        Array.isArray(value)
      ) {
        throw new TypeError("machine-not-object");
      }
      const row = value as Record<string, unknown>;
      if (
        typeof row["id"] !== "string" ||
        row["id"] !== parse(filename).name ||
        typeof row["platform"] !== "string" ||
        typeof row["arch"] !== "string" ||
        typeof row["lastSeenAt"] !== "string" ||
        !Array.isArray(row["labels"]) ||
        row["labels"].some((label) => typeof label !== "string")
      ) {
        throw new TypeError("machine-schema");
      }
      machines.push({
        id: row["id"],
        platform: row["platform"],
        arch: row["arch"],
        lastSeenAt: row["lastSeenAt"],
        labels: row["labels"] as string[],
      });
    } catch {
      diagnostics.push(
        optionalDiagnostic(
          "MACHINE_INVALID",
          relativePath,
          "Skipped malformed machine-local metadata.",
        ),
      );
    }
  }
  return { machines, diagnostics };
}

export async function loadAgents(
  root: string,
  now: Date,
): Promise<{
  agents: AgentsRegistry;
  diagnostics: ProjectDiagnostic[];
}> {
  const relativePath = ".kanban/agents.yaml";
  const path = join(root, relativePath);
  try {
    await assertAuthoritativePath(root, path);
    const source = await readUtf8Bounded(path, LIMITS.metadataBytes);
    const document = parseDocument(source, {
      uniqueKeys: true,
    });
    if (document.errors.length > 0 || document.warnings.length > 0) {
      throw new TypeError("agents-yaml");
    }
    const value: unknown = document.toJS({ maxAliasCount: 0 });
    assertBoundedJsonValue(value);
    if (
      value === null ||
      typeof value !== "object" ||
      Array.isArray(value)
    ) {
      throw new TypeError("agents-mapping");
    }
    const row = value as Record<string, unknown>;
    if (
      row["version"] !== 1 ||
      !Array.isArray(row["tier1Recognised"]) ||
      !Array.isArray(row["tier2Frameworks"]) ||
      !Array.isArray(row["tier3Custom"]) ||
      !Array.isArray(row["memberBindings"])
    ) {
      throw new TypeError("agents-schema");
    }
    const tier1Recognised = row["tier1Recognised"] as unknown[];
    const tier2Frameworks = row["tier2Frameworks"] as unknown[];
    const tier3Custom = row["tier3Custom"] as unknown[];
    const runtimes = [
      ...tier1Recognised,
      ...tier2Frameworks,
      ...tier3Custom,
    ];
    if (
      runtimes.some(
        (entry) =>
          entry === null ||
          typeof entry !== "object" ||
          Array.isArray(entry),
      ) ||
      row["memberBindings"].some(
        (entry) =>
          entry === null ||
          typeof entry !== "object" ||
          Array.isArray(entry),
      )
    ) {
      throw new TypeError("agents-entry");
    }
    return {
      agents: {
        status: "available",
        version: 1,
        runtimes: runtimes as Array<Record<string, JsonValue>>,
        memberBindings: row["memberBindings"] as Array<
          Record<string, JsonValue>
        >,
      },
      diagnostics: [],
    };
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return {
        agents: {
          status: "missing",
          version: null,
          runtimes: [],
          memberBindings: [],
        },
        diagnostics: [],
      };
    }
    let sourceHash = "sha256:unavailable";
    try {
      const source = await readUtf8Bounded(path, LIMITS.metadataBytes);
      sourceHash = hashBytes(source);
    } catch {
      // The safe hash is optional when the source cannot be read.
    }
    const quarantinePath = join(
      root,
      ".kanban",
      "agents.yaml.quarantine.log",
    );
    await assertAuthoritativePath(root, quarantinePath, true);
    await appendFile(
      quarantinePath,
      `${JSON.stringify({
        ts: now.toISOString(),
        reason: "schema-invalid",
        issues: ["registry-disabled"],
        sourceHash,
      })}\n`,
      { encoding: "utf8", flag: "a" },
    );
    return {
      agents: {
        status: "disabled",
        version: null,
        runtimes: [],
        memberBindings: [],
      },
      diagnostics: [
        {
          ...optionalDiagnostic(
            "AGENTS_REGISTRY_QUARANTINED",
            relativePath,
            "Disabled the Agent registry, preserved its bytes, and appended a minimized quarantine receipt.",
          ),
          sourceHash,
        },
      ],
    };
  }
}

export interface AgentsBindingRemovalPlan {
  readonly relativePath: string;
  readonly content: string;
  readonly expectedHash: string;
}

/**
 * Prepares an atomic-transaction change that removes every Agent registry
 * `memberBindings` entry for `memberId`, preserving every other key and the
 * surrounding YAML formatting. Returns `null` when `agents.yaml` is missing,
 * quarantined/malformed, or already has no binding for this Member, so a
 * Member update can proceed without inventing or executing anything.
 */
export async function planAgentsMemberBindingRemoval(
  root: string,
  memberId: string,
): Promise<AgentsBindingRemovalPlan | null> {
  const relativePath = ".kanban/agents.yaml";
  const path = join(root, relativePath);
  let source: string;
  try {
    await assertAuthoritativePath(root, path);
    source = await readUtf8Bounded(path, LIMITS.metadataBytes);
  } catch {
    return null;
  }
  try {
    const document = parseDocument(source, {
      uniqueKeys: true,
    });
    if (document.errors.length > 0 || document.warnings.length > 0) {
      return null;
    }
    const value: unknown = document.toJS({ maxAliasCount: 0 });
    assertBoundedJsonValue(value);
    if (
      value === null ||
      typeof value !== "object" ||
      Array.isArray(value)
    ) {
      return null;
    }
    const row = value as Record<string, unknown>;
    if (row["version"] !== 1 || !Array.isArray(row["memberBindings"])) {
      return null;
    }
    const bindings = row["memberBindings"];
    const remaining = bindings.filter((entry) => {
      if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
        return true;
      }
      return (entry as Record<string, unknown>)["memberId"] !== memberId;
    });
    if (remaining.length === bindings.length) {
      return null;
    }
    document.set("memberBindings", remaining);
    return {
      relativePath,
      content: document.toString(),
      expectedHash: hashBytes(source),
    };
  } catch {
    return null;
  }
}

export async function loadOptionalProjectData(
  root: string,
  tickets: readonly Ticket[],
  now: Date,
): Promise<OptionalLoadResult> {
  const [
    content,
    members,
    sessions,
    leases,
    conflicts,
    machines,
    agents,
  ] = await Promise.all([
    loadCommentsAndActivity(root, tickets),
    loadMembers(root),
    loadSessions(root),
    loadLeases(root),
    loadConflicts(root),
    loadMachines(root),
    loadAgents(root, now),
  ]);
  return {
    comments: content.comments,
    activity: content.activity,
    members: members.members,
    sessions: sessions.sessions,
    leases: leases.leases,
    conflicts: conflicts.conflicts,
    machines: machines.machines,
    agents: agents.agents,
    diagnostics: [
      ...content.diagnostics,
      ...members.diagnostics,
      ...sessions.diagnostics,
      ...leases.diagnostics,
      ...conflicts.diagnostics,
      ...machines.diagnostics,
      ...agents.diagnostics,
    ],
  };
}
