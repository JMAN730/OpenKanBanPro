import { createHash, randomUUID } from "node:crypto";
import type { Dirent } from "node:fs";
import { appendFile, lstat, readdir } from "node:fs/promises";
import { join, parse } from "node:path";
import { relative } from "node:path";

import { watch, type FSWatcher } from "chokidar";

import { normalizeV8Board, parseBoardDocument } from "../formats/board-codec";
import {
  encodeBoardDocument,
  migrateBoardToV8,
} from "../formats/migration";
import { decodeTicket, hashBytes } from "../formats/ticket-codec";
import { commitAtomicTransaction } from "../filesystem/atomic-transaction";
import {
  assertAuthoritativePath,
  canonicalizeApprovedRoot,
} from "../filesystem/path-policy";
import { readUtf8Bounded } from "../filesystem/read-bounded";
import { LIMITS } from "../model/limits";
import type {
  JsonValue,
  OpenProject,
  OpenedProject,
  ProjectCapability,
  ProjectDiagnostic,
  ProjectEngine,
  ProjectIntent,
  ProjectNotice,
  ProjectOutcome,
  ProjectSnapshot,
  Ticket,
} from "../model/types";
import type { AtomicChange } from "../filesystem/atomic-transaction";
import {
  loadAgents,
  loadLeases,
  loadMembers,
  loadOptionalProjectData,
  loadSessions,
  planAgentsMemberBindingRemoval,
} from "../stores/optional-loaders";
import { ResourceLockManager } from "../coordination/resource-lock";
import { withEncodedHash } from "../formats/ticket-writer";
import { appendAuditReceipt } from "../stores/audit-store";
import { assertSafeBasename } from "../filesystem/path-policy";
import { encodeConflict } from "../formats/conflict-writer";
import type { TicketPatch } from "../model/types";
import {
  recoverInterruptedTrashJournals,
  restoreTicket,
  softDeleteTicket,
} from "../stores/trash-store";
import { NoticeQueue } from "./notice-queue";
import {
  decodeMember,
  withMemberHash,
} from "../formats/member-codec";
import { assertBoundedJsonValue } from "../formats/safe-data";
import type { Member } from "../model/types";
import {
  encodeSessionDocument,
  readSessionDocuments,
  sessionRelativeRoot,
  summarizeSession,
  validateSessionId,
} from "../stores/session-metadata-store";

export interface ProjectEngineOptions {
  readonly recoveryStoreRoot: string;
  readonly now?: () => Date;
  readonly randomId?: () => string;
  readonly maxNewAttachmentBytes?: number;
}

interface ProjectContext {
  readonly root: string;
  snapshot: ProjectSnapshot;
  readonly idempotency: Map<
    string,
    { readonly fingerprint: string; readonly outcome: ProjectOutcome }
  >;
  readonly notices: ProjectNotice[];
  readonly locks: ResourceLockManager;
  readonly subscribers: Set<NoticeQueue>;
  watcher: FSWatcher | null;
  watcherReady: Promise<void> | null;
  readonly selfWrites: Map<string, number>;
}

function projectIdentity(canonicalRoot: string): string {
  return `prj_${createHash("sha256").update(canonicalRoot).digest("hex").slice(0, 16)}`;
}

function diagnostic(
  code: string,
  classification: ProjectDiagnostic["classification"],
  relativePath: string,
  action: string,
): ProjectDiagnostic {
  return {
    code,
    severity: "error",
    classification,
    relativePath,
    action,
    mutationAllowed: false,
  };
}

export class DefaultProjectEngine implements ProjectEngine {
  readonly #contexts = new Map<string, ProjectContext>();
  readonly #now: () => Date;
  readonly #randomId: () => string;

  public constructor(private readonly options: ProjectEngineOptions) {
    this.#now = options.now ?? (() => new Date());
    this.#randomId = options.randomId ?? randomUUID;
  }

  #fingerprintIntent(intent: ProjectIntent): string {
    return hashBytes(
      JSON.stringify(intent, (_key, value: unknown) =>
        value instanceof Uint8Array
          ? { bytes: value.byteLength, hash: hashBytes(value) }
          : value,
      ),
    );
  }

  #error(
    context: ProjectContext,
    code: string,
    message: string,
    retryable = false,
    details?: Readonly<Record<string, JsonValue>>,
  ): ProjectOutcome {
    return {
      status: "error",
      revision: context.snapshot.revision,
      error: {
        code,
        message,
        retryable,
        correlationId: this.#randomId(),
        ...(details === undefined ? {} : { details }),
      },
    };
  }

  #publish(
    context: ProjectContext,
    type: ProjectNotice["type"],
    entityId: string | undefined,
  ): ProjectNotice {
    const revision = context.snapshot.revision + 1;
    const notice: ProjectNotice = {
      revision,
      type,
      ...(entityId === undefined ? {} : { entityId }),
      correlationId: this.#randomId(),
    };
    context.notices.push(notice);
    if (context.notices.length > 1_000) {
      context.notices.splice(0, context.notices.length - 1_000);
    }
    for (const subscriber of context.subscribers) {
      subscriber.push(notice);
    }
    return notice;
  }

  #markSelfWrites(context: ProjectContext, relativePaths: readonly string[]): void {
    const until = Date.now() + 5_000;
    for (const relativePath of relativePaths) {
      context.selfWrites.set(relativePath.replaceAll("\\", "/"), until);
    }
  }

  async #refreshExternalTicket(
    context: ProjectContext,
    relativePath: string,
    event: "add" | "change" | "unlink",
  ): Promise<void> {
    const match = /^tickets\/([A-Za-z0-9_-]{1,128})\.md$/u.exec(
      relativePath,
    );
    if (match === null) {
      return;
    }
    const ticketId = match[1]!;
    const existing = context.snapshot.tickets.find(
      (ticket) => ticket.id === ticketId,
    );
    if (event === "unlink") {
      if (existing === undefined) {
        return;
      }
      const notice = this.#publish(
        context,
        "project.external-change",
        ticketId,
      );
      context.snapshot = {
        ...context.snapshot,
        revision: notice.revision,
        tickets: context.snapshot.tickets.filter(
          (ticket) => ticket.id !== ticketId,
        ),
      };
      return;
    }
    try {
      const source = await readUtf8Bounded(
        join(context.root, "tickets", `${ticketId}.md`),
        LIMITS.ticketBytes,
      );
      const decoded = decodeTicket(source, ticketId, this.#now());
      if (existing?.hash === decoded.ticket.hash) {
        return;
      }
      const notice = this.#publish(
        context,
        "project.external-change",
        ticketId,
      );
      context.snapshot = {
        ...context.snapshot,
        revision: notice.revision,
        tickets: [
          ...context.snapshot.tickets.filter(
            (ticket) => ticket.id !== ticketId,
          ),
          decoded.ticket,
        ].sort((left, right) => {
          const status = left.status.localeCompare(right.status);
          return status === 0
            ? left.rank.localeCompare(right.rank)
            : status;
        }),
        diagnostics: [...context.snapshot.diagnostics, ...decoded.diagnostics],
      };
    } catch (error) {
      const code =
        error instanceof Error && error.message.startsWith("TICKET_")
          ? error.message
          : "TICKET_EXTERNAL_INVALID";
      const finding = diagnostic(
        code,
        code.includes("LIMIT") ? "limit" : "corrupt",
        relativePath,
        "Disabled mutation after an invalid external canonical edit.",
      );
      const notice = this.#publish(
        context,
        "project.external-change",
        ticketId,
      );
      context.snapshot = {
        ...context.snapshot,
        revision: notice.revision,
        diagnostics: [...context.snapshot.diagnostics, finding],
        mutationAllowed: false,
      };
    }
  }

  async #handleExternalChange(
    context: ProjectContext,
    event: "add" | "change" | "unlink",
    absolutePath: string,
  ): Promise<void> {
    const relativePath = relative(context.root, absolutePath).replaceAll(
      "\\",
      "/",
    );
    const suppression = context.selfWrites.get(relativePath);
    if (suppression !== undefined) {
      if (suppression >= Date.now()) {
        context.selfWrites.delete(relativePath);
        return;
      }
      context.selfWrites.delete(relativePath);
    }
    if (relativePath.startsWith("tickets/")) {
      await this.#refreshExternalTicket(context, relativePath, event);
      return;
    }
    if (relativePath === ".kanban/board.json" && event !== "unlink") {
      try {
        const source = await readUtf8Bounded(
          join(context.root, ".kanban", "board.json"),
          LIMITS.metadataBytes,
        );
        const board = normalizeV8Board(parseBoardDocument(source));
        if (JSON.stringify(board) === JSON.stringify(context.snapshot.board)) {
          return;
        }
        const notice = this.#publish(
          context,
          "project.external-change",
          "board",
        );
        context.snapshot = {
          ...context.snapshot,
          revision: notice.revision,
          board,
        };
      } catch (error) {
        const finding = diagnostic(
          error instanceof Error ? error.message : "BOARD_EXTERNAL_INVALID",
          "corrupt",
          ".kanban/board.json",
          "Disabled mutation after an invalid external Board edit.",
        );
        const notice = this.#publish(
          context,
          "project.external-change",
          "board",
        );
        context.snapshot = {
          ...context.snapshot,
          revision: notice.revision,
          diagnostics: [...context.snapshot.diagnostics, finding],
          mutationAllowed: false,
        };
      }
      return;
    }
    const attachment = /^attachments\/([^/]+)\/([^/]+)$/u.exec(relativePath);
    if (attachment !== null) {
      const ticket = context.snapshot.tickets.find(
        (item) => item.id === attachment[1],
      );
      const metadataPresent = ticket?.attachments.some(
        (item) => item.filename === attachment[2],
      );
      if (
        (event === "add" && metadataPresent === true) ||
        (event === "unlink" && metadataPresent !== true)
      ) {
        return;
      }
      const notice = this.#publish(
        context,
        "project.external-change",
        attachment[1],
      );
      context.snapshot = { ...context.snapshot, revision: notice.revision };
      return;
    }
    if (relativePath.startsWith(".kanban/team/members/")) {
      await this.#refreshExternalMembers(context, relativePath);
      return;
    }
    if (relativePath.startsWith(".kanban/sessions/")) {
      await this.#refreshExternalSessions(context, relativePath);
      return;
    }
    if (relativePath === ".kanban/agents.yaml") {
      await this.#refreshExternalAgents(context);
      return;
    }
    if (relativePath.startsWith(".kanban/leases/")) {
      await this.#refreshExternalLeases(context, relativePath);
    }
  }

  async #refreshExternalMembers(
    context: ProjectContext,
    relativePath: string,
  ): Promise<void> {
    const match = /^\.kanban\/team\/members\/([A-Za-z0-9_-]{1,128})\.md$/u.exec(
      relativePath,
    );
    let members;
    try {
      ({ members } = await loadMembers(context.root));
    } catch {
      return;
    }
    if (
      JSON.stringify(members) === JSON.stringify(context.snapshot.members)
    ) {
      return;
    }
    const notice = this.#publish(
      context,
      "project.external-change",
      match?.[1],
    );
    context.snapshot = { ...context.snapshot, revision: notice.revision, members };
  }

  async #refreshExternalSessions(
    context: ProjectContext,
    relativePath: string,
  ): Promise<void> {
    const match = /^\.kanban\/sessions\/([^/]+)\//u.exec(relativePath);
    let sessions;
    try {
      ({ sessions } = await loadSessions(context.root));
    } catch {
      return;
    }
    if (
      JSON.stringify(sessions) === JSON.stringify(context.snapshot.sessions)
    ) {
      return;
    }
    const notice = this.#publish(
      context,
      "project.external-change",
      match?.[1],
    );
    context.snapshot = { ...context.snapshot, revision: notice.revision, sessions };
  }

  async #refreshExternalLeases(
    context: ProjectContext,
    relativePath: string,
  ): Promise<void> {
    const match = /^\.kanban\/leases\/(.+)\.json$/u.exec(relativePath);
    let leases;
    try {
      ({ leases } = await loadLeases(context.root));
    } catch {
      return;
    }
    if (JSON.stringify(leases) === JSON.stringify(context.snapshot.leases)) {
      return;
    }
    const notice = this.#publish(
      context,
      "project.external-change",
      match === null ? undefined : match[1]!.replaceAll("__", "/"),
    );
    context.snapshot = { ...context.snapshot, revision: notice.revision, leases };
  }

  async #refreshExternalAgents(context: ProjectContext): Promise<void> {
    let agents;
    try {
      ({ agents } = await loadAgents(context.root, this.#now()));
    } catch {
      return;
    }
    if (JSON.stringify(agents) === JSON.stringify(context.snapshot.agents)) {
      return;
    }
    const notice = this.#publish(context, "project.external-change", "agents");
    context.snapshot = { ...context.snapshot, revision: notice.revision, agents };
  }

  async #rescanTickets(context: ProjectContext): Promise<void> {
    let entries;
    try {
      entries = await readdir(join(context.root, "tickets"), {
        withFileTypes: true,
      });
    } catch {
      return;
    }
    const seen = new Set<string>();
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith(".md")) {
        const ticketId = parse(entry.name).name;
        seen.add(ticketId);
        await this.#refreshExternalTicket(
          context,
          `tickets/${entry.name}`,
          context.snapshot.tickets.some((ticket) => ticket.id === ticketId)
            ? "change"
            : "add",
        );
      }
    }
    for (const ticket of context.snapshot.tickets) {
      if (!seen.has(ticket.id)) {
        await this.#refreshExternalTicket(
          context,
          `tickets/${ticket.id}.md`,
          "unlink",
        );
      }
    }
  }

  async #ensureWatcher(context: ProjectContext): Promise<void> {
    if (context.watcherReady !== null) {
      await context.watcherReady;
      return;
    }
    // Watch the whole Project root recursively rather than an itemized list
    // of subpaths: several of those subpaths (attachments/, .kanban/team/
    // members/, .kanban/sessions/, .kanban/leases/) do not exist until their
    // first write, and a platform watcher started on a not-yet-existing path
    // never observes it being created later. Recursing from an already
    // existing root reliably observes every depth once created.
    const watcher = watch(
      [context.root],
      {
        ignoreInitial: true,
        followSymlinks: false,
        awaitWriteFinish: {
          stabilityThreshold: 100,
          pollInterval: 20,
        },
      },
    );
    context.watcher = watcher;
    watcher.on("all", (event, path) => {
      if (event === "add" || event === "change" || event === "unlink") {
        void this.#handleExternalChange(context, event, path).catch(() => {
          // A watcher callback can only emit safe diagnostics on its next scan.
        });
      }
    });
    context.watcherReady = new Promise<void>((resolveReady) => {
      watcher.once("ready", () => {
        resolveReady();
      });
    }).then(async () => {
      await this.#rescanTickets(context);
    });
    await context.watcherReady;
  }

  async #createTicket(
    context: ProjectContext,
    intent: Extract<ProjectIntent, { type: "ticket.create" }>,
  ): Promise<ProjectOutcome> {
    const { ticket: input } = intent;
    try {
      assertSafeBasename(`${input.id}.md`);
    } catch {
      return this.#error(
        context,
        "TICKET_ID_INVALID",
        "The Ticket identity is invalid.",
      );
    }
    if (!/^[A-Za-z0-9_-]{1,128}$/u.test(input.id)) {
      return this.#error(
        context,
        "TICKET_ID_INVALID",
        "The Ticket identity is invalid.",
      );
    }
    if (
      input.title.trim() === "" ||
      input.title.length > 10_000 ||
      (input.body !== undefined &&
        Buffer.byteLength(input.body, "utf8") >
          LIMITS.ticketBytes - LIMITS.ticketFrontmatterBytes)
    ) {
      return this.#error(
        context,
        "TICKET_INPUT_INVALID",
        "The Ticket fields exceed their accepted bounds.",
      );
    }
    if (
      !context.snapshot.board.columns.some(
        (column) => column.id === input.status,
      )
    ) {
      return this.#error(
        context,
        "TICKET_STATUS_INVALID",
        "The requested Column does not exist.",
      );
    }
    if (
      context.snapshot.tickets.some(
        (ticket) =>
          ticket.id.normalize("NFKC").toLocaleLowerCase("en-US") ===
          input.id.normalize("NFKC").toLocaleLowerCase("en-US"),
      )
    ) {
      return this.#error(
        context,
        "TICKET_ALREADY_EXISTS",
        "A Ticket with this identity already exists.",
      );
    }
    const columnTickets = context.snapshot.tickets
      .filter((ticket) => ticket.status === input.status)
      .sort((left, right) => left.rank.localeCompare(right.rank));
    const previousRank = columnTickets.at(-1)?.rank;
    const draft: Ticket = {
      id: input.id,
      title: input.title.trim(),
      status: input.status,
      rank: input.rank ?? (previousRank === undefined ? "a0" : `${previousRank}m`),
      assignee: input.assignee ?? "",
      tags: input.tags === undefined ? [] : [...input.tags],
      created: this.#now().toISOString().slice(0, 10),
      type: input.type ?? "task",
      priority: input.priority ?? "none",
      body: input.body ?? "",
      hash: "",
      attachments: [],
      links: [],
      subtasks: [],
      customFields: {},
      extensions: {},
    };
    const encoded = withEncodedHash(draft);
    const resource = `tickets/${input.id}`;
    return await context.locks.withResources([resource], async () => {
      await commitAtomicTransaction({
        projectRoot: context.root,
        projectId: context.snapshot.projectId,
        recoveryStoreRoot: this.options.recoveryStoreRoot,
        recoveryCopyId: this.#randomId(),
        reason: "ticket-create",
        changes: [
          {
            relativePath: `tickets/${input.id}.md`,
            content: encoded.source,
            expectedHash: hashBytes(new Uint8Array()),
          },
        ],
      });
      this.#markSelfWrites(context, [`tickets/${input.id}.md`]);
      const notice = this.#publish(context, "ticket.created", input.id);
      context.snapshot = {
        ...context.snapshot,
        revision: notice.revision,
        tickets: [...context.snapshot.tickets, encoded.ticket].sort(
          (left, right) => {
            const status = left.status.localeCompare(right.status);
            return status === 0
              ? left.rank.localeCompare(right.rank)
              : status;
          },
        ),
      };
      try {
        await appendAuditReceipt(context.root, this.#now(), {
          verb: "ticket.create",
          args: { ticketId: input.id },
          actor: intent.actor,
          result: { ok: true, hash: encoded.ticket.hash },
        });
      } catch {
        // Canonical mutation is already durable; audit failure is surfaced later.
      }
      return {
        status: "ok",
        revision: notice.revision,
        data: encoded.ticket,
        notice,
      };
    });
  }

  #patchTicket(
    ticket: Ticket,
    patch: TicketPatch,
    actorMemberId: string | undefined,
  ): Ticket | null {
    const allowed = new Set([
      "assignee",
      "body",
      "completedAt",
      "dueDate",
      "epic",
      "icon",
      "iconColor",
      "modifiedBy",
      "priority",
      "rank",
      "sprint",
      "startDate",
      "status",
      "tags",
      "title",
      "type",
    ]);
    if (Object.keys(patch).some((key) => !allowed.has(key))) {
      return null;
    }
    if (
      (patch.title !== undefined &&
        (patch.title.trim() === "" || patch.title.length > 10_000)) ||
      (patch.body !== undefined &&
        Buffer.byteLength(patch.body, "utf8") >
          LIMITS.ticketBytes - LIMITS.ticketFrontmatterBytes) ||
      (patch.status !== undefined &&
        (!/^[A-Za-z0-9_-]{1,128}$/u.test(patch.status) ||
          patch.status === "")) ||
      (patch.rank !== undefined &&
        (patch.rank === "" || patch.rank.length > 1_024)) ||
      (patch.assignee !== undefined && patch.assignee.length > 128) ||
      (patch.tags !== undefined &&
        (patch.tags.length > 10_000 ||
          patch.tags.some(
            (tag) => typeof tag !== "string" || tag.length > 1_024,
          )))
    ) {
      return null;
    }
    const priority = patch.priority;
    if (
      priority !== undefined &&
      !["none", "low", "medium", "high", "critical"].includes(priority)
    ) {
      return null;
    }
    const type = patch.type;
    if (
      type !== undefined &&
      !["task", "bug", "feature", "story", "spike"].includes(type)
    ) {
      return null;
    }
    const next = {
      ...ticket,
      ...patch,
      ...(patch.tags === undefined ? {} : { tags: [...patch.tags] }),
      modified: this.#now().toISOString(),
      ...(actorMemberId === undefined
        ? {}
        : { modifiedBy: actorMemberId }),
    };
    return withEncodedHash(next).ticket;
  }

  async #recordConflict(
    context: ProjectContext,
    input: {
      readonly ticketId: string;
      readonly actor: Extract<ProjectIntent, { requestId: string }>["actor"];
      readonly expectedHash: string;
      readonly current: Ticket;
      readonly rejected: Ticket;
    },
  ): Promise<ProjectOutcome> {
    const rawId = this.#randomId().replaceAll(/[^A-Za-z0-9_-]/gu, "_");
    const conflictId = `cfl_${rawId}`;
    const detectedAt = this.#now().toISOString();
    const conflictSource = encodeConflict({
      id: conflictId,
      ticketId: input.ticketId,
      detectedAt,
      actor: input.actor,
      expectedHash: input.expectedHash,
      current: input.current,
      rejected: input.rejected,
    });
    await commitAtomicTransaction({
      projectRoot: context.root,
      projectId: context.snapshot.projectId,
      recoveryStoreRoot: this.options.recoveryStoreRoot,
      recoveryCopyId: this.#randomId(),
      reason: "conflict-create",
      changes: [
        {
          relativePath: `.kanban/conflicts/${conflictId}.md`,
          content: conflictSource,
          expectedHash: hashBytes(new Uint8Array()),
        },
      ],
    });
    this.#markSelfWrites(context, [
      `.kanban/conflicts/${conflictId}.md`,
    ]);
    const notice = this.#publish(context, "conflict.created", conflictId);
    const summary = {
      id: conflictId,
      ticketId: input.ticketId,
      detectedAt,
      localHash: input.current.hash,
      remoteHash: input.rejected.hash,
      resolution: null,
    } as const;
    context.snapshot = {
      ...context.snapshot,
      revision: notice.revision,
      tickets: context.snapshot.tickets.map((ticket) =>
        ticket.id === input.current.id ? input.current : ticket,
      ),
      conflicts: [...context.snapshot.conflicts, summary],
    };
    try {
      await appendAuditReceipt(context.root, this.#now(), {
        verb: "ticket.conflict",
        args: { ticketId: input.ticketId, conflictId },
        actor: input.actor,
        result: {
          ok: false,
          code: "TICKET_STALE_WRITE",
          currentHash: input.current.hash,
        },
      });
    } catch {
      // Conflict preservation is durable even if its audit append fails.
    }
    return {
      status: "conflict",
      revision: notice.revision,
      error: {
        code: "TICKET_STALE_WRITE",
        message:
          "The Ticket changed after the caller's revision; both versions were preserved.",
        retryable: false,
        correlationId: notice.correlationId,
        details: { ticketId: input.ticketId },
      },
      data: { conflictId },
    };
  }

  async #updateTicket(
    context: ProjectContext,
    intent:
      | Extract<ProjectIntent, { type: "ticket.update" }>
      | Extract<ProjectIntent, { type: "ticket.move" }>,
  ): Promise<ProjectOutcome> {
    const existing = context.snapshot.tickets.find(
      (ticket) => ticket.id === intent.ticketId,
    );
    if (existing === undefined) {
      return this.#error(
        context,
        "TICKET_NOT_FOUND",
        "The requested Ticket does not exist.",
      );
    }
    const patch: TicketPatch =
      intent.type === "ticket.move"
        ? { status: intent.status, rank: intent.rank }
        : intent.patch;
    if (
      patch.status !== undefined &&
      !context.snapshot.board.columns.some(
        (column) => column.id === patch.status,
      )
    ) {
      return this.#error(
        context,
        "TICKET_STATUS_INVALID",
        "The requested Column does not exist.",
      );
    }
    const candidate = this.#patchTicket(
      existing,
      patch,
      intent.actor.memberId,
    );
    if (candidate === null) {
      return this.#error(
        context,
        "TICKET_INPUT_INVALID",
        "The Ticket patch contains invalid or over-limit fields.",
      );
    }
    const path = join(context.root, "tickets", `${intent.ticketId}.md`);
    return await context.locks.withResources(
      [`tickets/${intent.ticketId}`],
      async () => {
        await assertAuthoritativePath(context.root, path);
        const currentSource = await readUtf8Bounded(path, LIMITS.ticketBytes);
        const currentHash = hashBytes(currentSource);
        const current = decodeTicket(
          currentSource,
          intent.ticketId,
          this.#now(),
        ).ticket;
        const currentCandidate = this.#patchTicket(
          current,
          patch,
          intent.actor.memberId,
        );
        if (currentCandidate === null) {
          return this.#error(
            context,
            "TICKET_INPUT_INVALID",
            "The Ticket patch contains invalid fields.",
          );
        }
        if (currentHash !== intent.expectedHash) {
          const rejected = withEncodedHash(currentCandidate).ticket;
          return await this.#recordConflict(context, {
            ticketId: intent.ticketId,
            actor: intent.actor,
            expectedHash: intent.expectedHash,
            current,
            rejected,
          });
        }

        const encoded = withEncodedHash(currentCandidate);
        await commitAtomicTransaction({
          projectRoot: context.root,
          projectId: context.snapshot.projectId,
          recoveryStoreRoot: this.options.recoveryStoreRoot,
          recoveryCopyId: this.#randomId(),
          reason: "ticket-update",
          changes: [
            {
              relativePath: `tickets/${intent.ticketId}.md`,
              content: encoded.source,
              expectedHash: currentHash,
            },
          ],
        });
        this.#markSelfWrites(context, [
          `tickets/${intent.ticketId}.md`,
        ]);
        const notice = this.#publish(
          context,
          "ticket.updated",
          intent.ticketId,
        );
        context.snapshot = {
          ...context.snapshot,
          revision: notice.revision,
          tickets: context.snapshot.tickets
            .map((ticket) =>
              ticket.id === intent.ticketId ? encoded.ticket : ticket,
            )
            .sort((left, right) => {
              const status = left.status.localeCompare(right.status);
              return status === 0
                ? left.rank.localeCompare(right.rank)
                : status;
            }),
        };
        try {
          await appendAuditReceipt(context.root, this.#now(), {
            verb:
              intent.type === "ticket.move"
                ? "ticket.move"
                : "ticket.update",
            args: {
              ticketId: intent.ticketId,
              fields: Object.keys(patch).sort(),
            },
            actor: intent.actor,
            result: { ok: true, hash: encoded.ticket.hash },
          });
        } catch {
          // Canonical mutation is already durable; audit append is best-effort.
        }
        return {
          status: "ok",
          revision: notice.revision,
          data: encoded.ticket,
          notice,
        };
      },
    );
  }

  async #changeTicketLink(
    context: ProjectContext,
    intent:
      | Extract<ProjectIntent, { type: "ticket.link.add" }>
      | Extract<ProjectIntent, { type: "ticket.link.remove" }>,
  ): Promise<ProjectOutcome> {
    if (
      intent.from === intent.to ||
      !["blocks", "relates_to", "duplicates", "parent"].includes(
        intent.linkType,
      )
    ) {
      return this.#error(
        context,
        "TICKET_LINK_INVALID",
        "A relationship must connect two distinct Tickets.",
      );
    }
    const fromSnapshot = context.snapshot.tickets.find(
      (ticket) => ticket.id === intent.from,
    );
    const toSnapshot = context.snapshot.tickets.find(
      (ticket) => ticket.id === intent.to,
    );
    if (fromSnapshot === undefined || toSnapshot === undefined) {
      return this.#error(
        context,
        "TICKET_NOT_FOUND",
        "One of the relationship Tickets does not exist.",
      );
    }
    return await context.locks.withResources(
      [`tickets/${intent.from}`, `tickets/${intent.to}`],
      async () => {
        const fromPath = join(
          context.root,
          "tickets",
          `${intent.from}.md`,
        );
        const toPath = join(context.root, "tickets", `${intent.to}.md`);
        await assertAuthoritativePath(context.root, fromPath);
        await assertAuthoritativePath(context.root, toPath);
        const [fromSource, toSource] = await Promise.all([
          readUtf8Bounded(fromPath, LIMITS.ticketBytes),
          readUtf8Bounded(toPath, LIMITS.ticketBytes),
        ]);
        const currentFrom = decodeTicket(
          fromSource,
          intent.from,
          this.#now(),
        ).ticket;
        const currentTo = decodeTicket(
          toSource,
          intent.to,
          this.#now(),
        ).ticket;

        const forward = {
          targetId: intent.to,
          type: intent.linkType,
        } as const;
        const inverse = {
          targetId: intent.from,
          type: intent.linkType,
          isInverse: true as const,
        };
        const isForward = (link: Ticket["links"][number]): boolean =>
          link.targetId === intent.to &&
          link.type === intent.linkType &&
          link.isInverse !== true;
        const isInverse = (link: Ticket["links"][number]): boolean =>
          link.targetId === intent.from &&
          link.type === intent.linkType &&
          link.isInverse === true;
        const nextFromLinks =
          intent.type === "ticket.link.add"
            ? currentFrom.links.some(isForward)
              ? [...currentFrom.links]
              : [...currentFrom.links, forward]
            : currentFrom.links.filter((link) => !isForward(link));
        const nextToLinks =
          intent.type === "ticket.link.add"
            ? currentTo.links.some(isInverse)
              ? [...currentTo.links]
              : [...currentTo.links, inverse]
            : currentTo.links.filter((link) => !isInverse(link));
        const nextFrom = withEncodedHash({
          ...currentFrom,
          links: nextFromLinks,
          modified: this.#now().toISOString(),
          ...(intent.actor.memberId === undefined
            ? {}
            : { modifiedBy: intent.actor.memberId }),
        }).ticket;
        const nextTo = withEncodedHash({
          ...currentTo,
          links: nextToLinks,
          modified: this.#now().toISOString(),
          ...(intent.actor.memberId === undefined
            ? {}
            : { modifiedBy: intent.actor.memberId }),
        }).ticket;

        if (currentFrom.hash !== intent.expectedFromHash) {
          return await this.#recordConflict(context, {
            ticketId: intent.from,
            actor: intent.actor,
            expectedHash: intent.expectedFromHash,
            current: currentFrom,
            rejected: nextFrom,
          });
        }
        if (currentTo.hash !== intent.expectedToHash) {
          return await this.#recordConflict(context, {
            ticketId: intent.to,
            actor: intent.actor,
            expectedHash: intent.expectedToHash,
            current: currentTo,
            rejected: nextTo,
          });
        }
        const fromEncoded = withEncodedHash(nextFrom);
        const toEncoded = withEncodedHash(nextTo);
        await commitAtomicTransaction({
          projectRoot: context.root,
          projectId: context.snapshot.projectId,
          recoveryStoreRoot: this.options.recoveryStoreRoot,
          recoveryCopyId: this.#randomId(),
          reason:
            intent.type === "ticket.link.add"
              ? "ticket-link-add"
              : "ticket-link-remove",
          changes: [
            {
              relativePath: `tickets/${intent.from}.md`,
              content: fromEncoded.source,
              expectedHash: currentFrom.hash,
            },
            {
              relativePath: `tickets/${intent.to}.md`,
              content: toEncoded.source,
              expectedHash: currentTo.hash,
            },
          ],
        });
        this.#markSelfWrites(context, [
          `tickets/${intent.from}.md`,
          `tickets/${intent.to}.md`,
        ]);
        const notice = this.#publish(
          context,
          "ticket.links-changed",
          intent.from,
        );
        context.snapshot = {
          ...context.snapshot,
          revision: notice.revision,
          tickets: context.snapshot.tickets.map((ticket) =>
            ticket.id === intent.from
              ? fromEncoded.ticket
              : ticket.id === intent.to
                ? toEncoded.ticket
                : ticket,
          ),
        };
        try {
          await appendAuditReceipt(context.root, this.#now(), {
            verb:
              intent.type === "ticket.link.add"
                ? "ticket.link.add"
                : "ticket.link.remove",
            args: {
              from: intent.from,
              to: intent.to,
              type: intent.linkType,
            },
            actor: intent.actor,
            result: {
              ok: true,
              fromHash: fromEncoded.ticket.hash,
              toHash: toEncoded.ticket.hash,
            },
          });
        } catch {
          // The reciprocal canonical write remains durable.
        }
        return {
          status: "ok",
          revision: notice.revision,
          data: { from: fromEncoded.ticket, to: toEncoded.ticket },
          notice,
        };
      },
    );
  }

  async #softDeleteTicket(
    context: ProjectContext,
    intent: Extract<ProjectIntent, { type: "ticket.soft-delete" }>,
  ): Promise<ProjectOutcome> {
    const existing = context.snapshot.tickets.find(
      (ticket) => ticket.id === intent.ticketId,
    );
    if (existing === undefined) {
      return this.#error(
        context,
        "TICKET_NOT_FOUND",
        "The requested Ticket does not exist.",
      );
    }
    return await context.locks.withResources(
      [`tickets/${intent.ticketId}`],
      async () => {
        const path = join(
          context.root,
          "tickets",
          `${intent.ticketId}.md`,
        );
        const source = await readUtf8Bounded(path, LIMITS.ticketBytes);
        const current = decodeTicket(
          source,
          intent.ticketId,
          this.#now(),
        ).ticket;
        if (current.hash !== intent.expectedHash) {
          return await this.#recordConflict(context, {
            ticketId: intent.ticketId,
            actor: intent.actor,
            expectedHash: intent.expectedHash,
            current,
            rejected: withEncodedHash({
              ...current,
              extensions: {
                ...current.extensions,
                openKanbanRejectedOperation: "soft-delete",
              },
            }).ticket,
          });
        }
        await softDeleteTicket({
          projectRoot: context.root,
          ticketId: intent.ticketId,
          transactionId: this.#randomId().replaceAll(
            /[^A-Za-z0-9_-]/gu,
            "_",
          ),
          deletedAt: this.#now().toISOString(),
        });
        this.#markSelfWrites(context, [
          `tickets/${intent.ticketId}.md`,
          `attachments/${intent.ticketId}`,
        ]);
        const notice = this.#publish(
          context,
          "ticket.deleted",
          intent.ticketId,
        );
        context.snapshot = {
          ...context.snapshot,
          revision: notice.revision,
          tickets: context.snapshot.tickets.filter(
            (ticket) => ticket.id !== intent.ticketId,
          ),
        };
        try {
          await appendAuditReceipt(context.root, this.#now(), {
            verb: "ticket.delete",
            args: { ticketId: intent.ticketId },
            actor: intent.actor,
            result: { ok: true, hash: current.hash },
          });
        } catch {
          // Trash is durable even if its audit append fails.
        }
        return {
          status: "ok",
          revision: notice.revision,
          data: { ticketId: intent.ticketId, deleted: true },
          notice,
        };
      },
    );
  }

  async #restoreTicket(
    context: ProjectContext,
    intent: Extract<ProjectIntent, { type: "ticket.restore" }>,
  ): Promise<ProjectOutcome> {
    if (
      context.snapshot.tickets.some(
        (ticket) =>
          ticket.id.normalize("NFKC").toLocaleLowerCase("en-US") ===
          intent.ticketId.normalize("NFKC").toLocaleLowerCase("en-US"),
      )
    ) {
      return this.#error(
        context,
        "RESTORE_COLLISION",
        "An active Ticket already uses this identity.",
      );
    }
    return await context.locks.withResources(
      [`tickets/${intent.ticketId}`],
      async () => {
        let bytes: Uint8Array;
        try {
          bytes = await restoreTicket({
            projectRoot: context.root,
            ticketId: intent.ticketId,
            transactionId: this.#randomId().replaceAll(
              /[^A-Za-z0-9_-]/gu,
              "_",
            ),
          });
          this.#markSelfWrites(context, [
            `tickets/${intent.ticketId}.md`,
            `attachments/${intent.ticketId}`,
          ]);
        } catch (error) {
          return this.#error(
            context,
            error instanceof Error && error.message === "RESTORE_COLLISION"
              ? "RESTORE_COLLISION"
              : "TRASH_ENTRY_NOT_FOUND",
            "The Ticket could not be safely restored.",
          );
        }
        const restored = decodeTicket(
          Buffer.from(bytes).toString("utf8"),
          intent.ticketId,
          this.#now(),
        ).ticket;
        const notice = this.#publish(
          context,
          "ticket.restored",
          intent.ticketId,
        );
        context.snapshot = {
          ...context.snapshot,
          revision: notice.revision,
          tickets: [...context.snapshot.tickets, restored].sort(
            (left, right) => {
              const status = left.status.localeCompare(right.status);
              return status === 0
                ? left.rank.localeCompare(right.rank)
                : status;
            },
          ),
        };
        try {
          await appendAuditReceipt(context.root, this.#now(), {
            verb: "ticket.restore",
            args: { ticketId: intent.ticketId },
            actor: intent.actor,
            result: { ok: true, hash: restored.hash },
          });
        } catch {
          // Restore is durable even if its audit append fails.
        }
        return {
          status: "ok",
          revision: notice.revision,
          data: restored,
          notice,
        };
      },
    );
  }

  async #addAttachment(
    context: ProjectContext,
    intent: Extract<ProjectIntent, { type: "attachment.add" }>,
  ): Promise<ProjectOutcome> {
    try {
      assertSafeBasename(intent.filename);
    } catch {
      return this.#error(
        context,
        "ATTACHMENT_NAME_INVALID",
        "The attachment filename is unsafe.",
      );
    }
    const maximum = Math.min(
      this.options.maxNewAttachmentBytes ?? LIMITS.newAttachmentBytes,
      LIMITS.newAttachmentBytes,
    );
    if (
      !(intent.content instanceof Uint8Array) ||
      intent.content.byteLength > maximum
    ) {
      return this.#error(
        context,
        "ATTACHMENT_SIZE_LIMIT",
        "The attachment exceeds the configured size limit.",
      );
    }
    if (
      !/^[A-Za-z0-9_-]{1,128}$/u.test(intent.attachmentId) ||
      !/^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+$/u.test(
        intent.mimeType,
      )
    ) {
      return this.#error(
        context,
        "ATTACHMENT_INPUT_INVALID",
        "The attachment metadata is invalid.",
      );
    }
    const ticket = context.snapshot.tickets.find(
      (item) => item.id === intent.ticketId,
    );
    if (ticket === undefined) {
      return this.#error(
        context,
        "TICKET_NOT_FOUND",
        "The attachment Ticket does not exist.",
      );
    }
    if (
      ticket.attachments.some(
        (attachment) => attachment.id === intent.attachmentId,
      )
    ) {
      return this.#error(
        context,
        "ATTACHMENT_ID_COLLISION",
        "An attachment already uses this identity.",
      );
    }
    const normalizedName = intent.filename
      .normalize("NFKC")
      .toLocaleLowerCase("en-US");
    if (
      ticket.attachments.some(
        (attachment) =>
          attachment.filename
            .normalize("NFKC")
            .toLocaleLowerCase("en-US") === normalizedName,
      )
    ) {
      return this.#error(
        context,
        "ATTACHMENT_NAME_COLLISION",
        "An attachment already uses this filename.",
      );
    }

    return await context.locks.withResources(
      [`tickets/${intent.ticketId}`],
      async () => {
        const ticketPath = join(
          context.root,
          "tickets",
          `${intent.ticketId}.md`,
        );
        const ticketSource = await readUtf8Bounded(
          ticketPath,
          LIMITS.ticketBytes,
        );
        const current = decodeTicket(
          ticketSource,
          intent.ticketId,
          this.#now(),
        ).ticket;
        const directory = join(
          context.root,
          "attachments",
          intent.ticketId,
        );
        await assertAuthoritativePath(context.root, directory, true);
        try {
          const entries = await readdir(directory, { withFileTypes: true });
          if (
            entries.some(
              (entry) =>
                entry.name.normalize("NFKC").toLocaleLowerCase("en-US") ===
                normalizedName,
            )
          ) {
            return this.#error(
              context,
              "ATTACHMENT_NAME_COLLISION",
              "An attachment already uses this filename.",
            );
          }
        } catch (error) {
          if (
            !(
              error instanceof Error &&
              "code" in error &&
              error.code === "ENOENT"
            )
          ) {
            throw error;
          }
        }
        const attachment = {
          id: intent.attachmentId,
          filename: intent.filename,
          mimeType: intent.mimeType,
          size: intent.content.byteLength,
          created: this.#now().toISOString(),
          extensions: {},
        } as const;
        const candidate = withEncodedHash({
          ...current,
          attachments: [...current.attachments, attachment],
          modified: this.#now().toISOString(),
          ...(intent.actor.memberId === undefined
            ? {}
            : { modifiedBy: intent.actor.memberId }),
        });
        if (current.hash !== intent.expectedHash) {
          return await this.#recordConflict(context, {
            ticketId: intent.ticketId,
            actor: intent.actor,
            expectedHash: intent.expectedHash,
            current,
            rejected: candidate.ticket,
          });
        }
        await commitAtomicTransaction({
          projectRoot: context.root,
          projectId: context.snapshot.projectId,
          recoveryStoreRoot: this.options.recoveryStoreRoot,
          recoveryCopyId: this.#randomId(),
          reason: "attachment-add",
          changes: [
            {
              relativePath: `tickets/${intent.ticketId}.md`,
              content: candidate.source,
              expectedHash: current.hash,
            },
            {
              relativePath: `attachments/${intent.ticketId}/${intent.filename}`,
              content: intent.content,
              expectedHash: hashBytes(new Uint8Array()),
            },
          ],
        });
        this.#markSelfWrites(context, [
          `tickets/${intent.ticketId}.md`,
          `attachments/${intent.ticketId}/${intent.filename}`,
        ]);
        const notice = this.#publish(
          context,
          "attachment.added",
          intent.attachmentId,
        );
        context.snapshot = {
          ...context.snapshot,
          revision: notice.revision,
          tickets: context.snapshot.tickets.map((item) =>
            item.id === intent.ticketId ? candidate.ticket : item,
          ),
        };
        try {
          await appendAuditReceipt(context.root, this.#now(), {
            verb: "attachment.add",
            args: {
              ticketId: intent.ticketId,
              attachmentId: intent.attachmentId,
              bytes: intent.content.byteLength,
            },
            actor: intent.actor,
            result: {
              ok: true,
              hash: hashBytes(intent.content),
              ticketHash: candidate.ticket.hash,
            },
          });
        } catch {
          // The attachment and Ticket metadata are already durable.
        }
        return {
          status: "ok",
          revision: notice.revision,
          data: candidate.ticket,
          notice,
        };
      },
    );
  }

  async #removeAttachment(
    context: ProjectContext,
    intent: Extract<ProjectIntent, { type: "attachment.remove" }>,
  ): Promise<ProjectOutcome> {
    const ticket = context.snapshot.tickets.find(
      (item) => item.id === intent.ticketId,
    );
    const attachment = ticket?.attachments.find(
      (item) => item.id === intent.attachmentId,
    );
    if (ticket === undefined || attachment === undefined) {
      return this.#error(
        context,
        "ATTACHMENT_NOT_FOUND",
        "The requested attachment does not exist.",
      );
    }
    try {
      assertSafeBasename(attachment.filename);
    } catch {
      return this.#error(
        context,
        "ATTACHMENT_NAME_INVALID",
        "The persisted attachment name is unsafe.",
      );
    }
    return await context.locks.withResources(
      [`tickets/${intent.ticketId}`],
      async () => {
        const path = join(
          context.root,
          "tickets",
          `${intent.ticketId}.md`,
        );
        const source = await readUtf8Bounded(path, LIMITS.ticketBytes);
        const current = decodeTicket(
          source,
          intent.ticketId,
          this.#now(),
        ).ticket;
        const currentAttachment = current.attachments.find(
          (item) => item.id === intent.attachmentId,
        );
        if (currentAttachment === undefined) {
          return this.#error(
            context,
            "ATTACHMENT_NOT_FOUND",
            "The requested attachment does not exist.",
          );
        }
        const candidate = withEncodedHash({
          ...current,
          attachments: current.attachments.filter(
            (item) => item.id !== intent.attachmentId,
          ),
          modified: this.#now().toISOString(),
          ...(intent.actor.memberId === undefined
            ? {}
            : { modifiedBy: intent.actor.memberId }),
        });
        if (current.hash !== intent.expectedHash) {
          return await this.#recordConflict(context, {
            ticketId: intent.ticketId,
            actor: intent.actor,
            expectedHash: intent.expectedHash,
            current,
            rejected: candidate.ticket,
          });
        }
        await commitAtomicTransaction({
          projectRoot: context.root,
          projectId: context.snapshot.projectId,
          recoveryStoreRoot: this.options.recoveryStoreRoot,
          recoveryCopyId: this.#randomId(),
          reason: "attachment-remove",
          changes: [
            {
              relativePath: `tickets/${intent.ticketId}.md`,
              content: candidate.source,
              expectedHash: current.hash,
            },
            {
              relativePath: `attachments/${intent.ticketId}/${currentAttachment.filename}`,
              delete: true,
            },
          ],
        });
        this.#markSelfWrites(context, [
          `tickets/${intent.ticketId}.md`,
          `attachments/${intent.ticketId}/${currentAttachment.filename}`,
        ]);
        const notice = this.#publish(
          context,
          "attachment.removed",
          intent.attachmentId,
        );
        context.snapshot = {
          ...context.snapshot,
          revision: notice.revision,
          tickets: context.snapshot.tickets.map((item) =>
            item.id === intent.ticketId ? candidate.ticket : item,
          ),
        };
        try {
          await appendAuditReceipt(context.root, this.#now(), {
            verb: "attachment.remove",
            args: {
              ticketId: intent.ticketId,
              attachmentId: intent.attachmentId,
            },
            actor: intent.actor,
            result: { ok: true, ticketHash: candidate.ticket.hash },
          });
        } catch {
          // The attachment removal and Ticket metadata are already durable.
        }
        return {
          status: "ok",
          revision: notice.revision,
          data: candidate.ticket,
          notice,
        };
      },
    );
  }

  async #acquireLease(
    context: ProjectContext,
    intent: Extract<ProjectIntent, { type: "lease.acquire" }>,
  ): Promise<ProjectOutcome> {
    const {
      encodeLease,
      leaseRelativePath,
      readLease,
      validateLeaseResource,
    } = await import("../stores/lease-store");
    if (!validateLeaseResource(intent.resource)) {
      return this.#error(
        context,
        "LEASE_RESOURCE_INVALID",
        "The requested Lease resource is invalid.",
      );
    }
    const defaultTtl =
      intent.resource === "agents-yaml" ||
      intent.resource.startsWith("member/")
        ? 30
        : 60;
    const ttlSeconds = intent.ttlSeconds ?? defaultTtl;
    if (
      !Number.isInteger(ttlSeconds) ||
      ttlSeconds < 5 ||
      ttlSeconds > 300
    ) {
      return this.#error(
        context,
        "LEASE_TTL_INVALID",
        "The requested Lease TTL is outside the supported range.",
      );
    }
    return await context.locks.withResources(
      [`lease/${intent.resource}`],
      async () => {
        let current;
        try {
          current = await readLease(context.root, intent.resource);
        } catch {
          return this.#error(
            context,
            "LEASE_INVALID",
            "The persisted Lease is malformed and was not overwritten.",
          );
        }
        const now = this.#now();
        const sameHolder =
          current?.lease.holder.machineId === intent.actor.machineId &&
          current.lease.holder.sessionId === intent.actor.sessionId;
        if (
          current !== null &&
          Date.parse(current.lease.expiresAt) > now.valueOf() &&
          !sameHolder
        ) {
          return this.#error(
            context,
            "LEASE_HELD_BY_OTHER",
            "Another live holder owns this Lease.",
            true,
            { resource: intent.resource },
          );
        }
        const acquiredAt =
          current !== null && sameHolder
            ? current.lease.acquiredAt
            : now.toISOString();
        const lease = {
          resource: intent.resource,
          holder: {
            machineId: intent.actor.machineId,
            ...(intent.actor.memberId === undefined
              ? {}
              : { memberId: intent.actor.memberId }),
            ...(intent.actor.sessionId === undefined
              ? {}
              : { sessionId: intent.actor.sessionId }),
          },
          acquiredAt,
          expiresAt: new Date(
            now.valueOf() + ttlSeconds * 1_000,
          ).toISOString(),
          ttlSeconds,
        } as const;
        await commitAtomicTransaction({
          projectRoot: context.root,
          projectId: context.snapshot.projectId,
          recoveryStoreRoot: this.options.recoveryStoreRoot,
          recoveryCopyId: this.#randomId(),
          reason: current === null ? "lease-acquire" : "lease-renew",
          changes: [
            {
              relativePath: leaseRelativePath(intent.resource),
              content: encodeLease(lease),
              expectedHash:
                current === null
                  ? hashBytes(new Uint8Array())
                  : current.hash,
            },
          ],
        });
        this.#markSelfWrites(context, [
          leaseRelativePath(intent.resource),
        ]);
        const notice = this.#publish(
          context,
          "lease.changed",
          intent.resource,
        );
        context.snapshot = {
          ...context.snapshot,
          revision: notice.revision,
          leases: [
            ...context.snapshot.leases.filter(
              (item) => item.resource !== intent.resource,
            ),
            lease,
          ],
        };
        try {
          await appendAuditReceipt(context.root, this.#now(), {
            verb: current === null ? "lease.acquire" : "lease.renew",
            args: {
              resource: intent.resource,
              ttlSeconds,
            },
            actor: intent.actor,
            result: { ok: true, expiresAt: lease.expiresAt },
          });
        } catch {
          // Lease state is already durable.
        }
        return {
          status: "ok",
          revision: notice.revision,
          data: lease,
          notice,
        };
      },
    );
  }

  async #releaseLease(
    context: ProjectContext,
    intent: Extract<ProjectIntent, { type: "lease.release" }>,
  ): Promise<ProjectOutcome> {
    const {
      leaseRelativePath,
      readLease,
      validateLeaseResource,
    } = await import("../stores/lease-store");
    if (!validateLeaseResource(intent.resource)) {
      return this.#error(
        context,
        "LEASE_RESOURCE_INVALID",
        "The requested Lease resource is invalid.",
      );
    }
    if (
      intent.force === true &&
      (intent.reason === undefined ||
        intent.reason.trim() === "" ||
        intent.reason.length > 1_000)
    ) {
      return this.#error(
        context,
        "LEASE_FORCE_REASON_REQUIRED",
        "An operator reason is required to force-release a Lease.",
      );
    }
    return await context.locks.withResources(
      [`lease/${intent.resource}`],
      async () => {
        let current;
        try {
          current = await readLease(context.root, intent.resource);
        } catch {
          return this.#error(
            context,
            "LEASE_INVALID",
            "The persisted Lease is malformed and was not removed.",
          );
        }
        if (current === null) {
          return this.#error(
            context,
            "LEASE_NOT_FOUND",
            "The requested Lease does not exist.",
          );
        }
        const ownsLease =
          current.lease.holder.machineId === intent.actor.machineId &&
          current.lease.holder.sessionId === intent.actor.sessionId;
        if (intent.force !== true && !ownsLease) {
          return this.#error(
            context,
            "LEASE_RELEASE_DENIED",
            "Only the current holder or an explicit operator force-release may remove the Lease.",
          );
        }
        await commitAtomicTransaction({
          projectRoot: context.root,
          projectId: context.snapshot.projectId,
          recoveryStoreRoot: this.options.recoveryStoreRoot,
          recoveryCopyId: this.#randomId(),
          reason:
            intent.force === true
              ? "lease-force-release"
              : "lease-release",
          changes: [
            {
              relativePath: leaseRelativePath(intent.resource),
              delete: true,
              expectedHash: current.hash,
            },
          ],
        });
        this.#markSelfWrites(context, [
          leaseRelativePath(intent.resource),
        ]);
        const notice = this.#publish(
          context,
          "lease.changed",
          intent.resource,
        );
        context.snapshot = {
          ...context.snapshot,
          revision: notice.revision,
          leases: context.snapshot.leases.filter(
            (item) => item.resource !== intent.resource,
          ),
        };
        try {
          await appendAuditReceipt(context.root, this.#now(), {
            verb:
              intent.force === true
                ? "lease.force-release"
                : "lease.release",
            args: {
              resource: intent.resource,
              ...(intent.force === true ? { reason: intent.reason! } : {}),
            },
            actor: intent.actor,
            result: { ok: true },
          });
        } catch {
          // Lease state is already durable.
        }
        return {
          status: "ok",
          revision: notice.revision,
          data: {
            resource: intent.resource,
            released: true,
            forced: intent.force === true,
          },
          notice,
        };
      },
    );
  }

  async #resolveConflict(
    context: ProjectContext,
    intent: Extract<ProjectIntent, { type: "conflict.resolve" }>,
  ): Promise<ProjectOutcome> {
    if (!/^[A-Za-z0-9_-]{1,128}$/u.test(intent.conflictId)) {
      return this.#error(
        context,
        "CONFLICT_ID_INVALID",
        "The Conflict identity is invalid.",
      );
    }
    const summary = context.snapshot.conflicts.find(
      (conflict) => conflict.id === intent.conflictId,
    );
    if (summary === undefined) {
      return this.#error(
        context,
        "CONFLICT_NOT_FOUND",
        "The requested Conflict does not exist.",
      );
    }
    const ticket = context.snapshot.tickets.find(
      (item) => item.id === summary.ticketId,
    );
    if (ticket === undefined) {
      return this.#error(
        context,
        "TICKET_NOT_FOUND",
        "The Conflict's Ticket does not exist.",
      );
    }
    return await context.locks.withResources(
      [
        `conflicts/${intent.conflictId}`,
        `tickets/${summary.ticketId}`,
      ],
      async () => {
        const conflictRelative = `.kanban/conflicts/${intent.conflictId}.md`;
        const conflictSource = await readUtf8Bounded(
          join(context.root, conflictRelative),
          LIMITS.metadataBytes,
        );
        const ticketSource = await readUtf8Bounded(
          join(context.root, "tickets", `${summary.ticketId}.md`),
          LIMITS.ticketBytes,
        );
        const current = decodeTicket(
          ticketSource,
          summary.ticketId,
          this.#now(),
        ).ticket;
        let selected = current;
        if (intent.strategy === "rejected") {
          const marker = "\n## Rejected\n\n```markdown\n";
          const start = conflictSource.indexOf(marker);
          const end = conflictSource.lastIndexOf("\n```\n");
          if (start < 0 || end <= start + marker.length) {
            return this.#error(
              context,
              "CONFLICT_CONTENT_INVALID",
              "The rejected Conflict version could not be safely decoded.",
            );
          }
          try {
            selected = decodeTicket(
              conflictSource.slice(start + marker.length, end),
              summary.ticketId,
              this.#now(),
            ).ticket;
          } catch {
            return this.#error(
              context,
              "CONFLICT_CONTENT_INVALID",
              "The rejected Conflict version could not be safely decoded.",
            );
          }
        } else if (intent.strategy === "merged") {
          if (intent.mergedPatch === undefined) {
            return this.#error(
              context,
              "CONFLICT_MERGE_REQUIRED",
              "A merged Ticket patch is required.",
            );
          }
          const merged = this.#patchTicket(
            current,
            intent.mergedPatch,
            intent.actor.memberId,
          );
          if (merged === null) {
            return this.#error(
              context,
              "TICKET_INPUT_INVALID",
              "The merged Ticket patch is invalid.",
            );
          }
          selected = merged;
        }
        const selectedEncoded = withEncodedHash(selected);
        if (current.hash !== intent.expectedTicketHash) {
          return await this.#recordConflict(context, {
            ticketId: summary.ticketId,
            actor: intent.actor,
            expectedHash: intent.expectedTicketHash,
            current,
            rejected: selectedEncoded.ticket,
          });
        }
        const archived = conflictSource.replace(
          /^resolution:\s*null\s*$/mu,
          `resolution: ${intent.strategy}`,
        );
        const changes: AtomicChange[] =
          [
            {
              relativePath: `.kanban/conflicts/archive/${intent.conflictId}.md`,
              content: archived,
              expectedHash: hashBytes(new Uint8Array()),
            },
            {
              relativePath: conflictRelative,
              delete: true,
              expectedHash: hashBytes(conflictSource),
            },
          ];
        if (intent.strategy !== "current") {
          changes.push({
            relativePath: `tickets/${summary.ticketId}.md`,
            content: selectedEncoded.source,
            expectedHash: current.hash,
          });
        }
        await commitAtomicTransaction({
          projectRoot: context.root,
          projectId: context.snapshot.projectId,
          recoveryStoreRoot: this.options.recoveryStoreRoot,
          recoveryCopyId: this.#randomId(),
          reason: "conflict-resolve",
          changes,
        });
        this.#markSelfWrites(context, [
          conflictRelative,
          `.kanban/conflicts/archive/${intent.conflictId}.md`,
          ...(intent.strategy === "current"
            ? []
            : [`tickets/${summary.ticketId}.md`]),
        ]);
        const notice = this.#publish(
          context,
          "conflict.resolved",
          intent.conflictId,
        );
        context.snapshot = {
          ...context.snapshot,
          revision: notice.revision,
          tickets: context.snapshot.tickets.map((item) =>
            item.id === summary.ticketId ? selectedEncoded.ticket : item,
          ),
          conflicts: context.snapshot.conflicts.filter(
            (conflict) => conflict.id !== intent.conflictId,
          ),
        };
        try {
          await appendAuditReceipt(context.root, this.#now(), {
            verb: "conflict.resolve",
            args: {
              conflictId: intent.conflictId,
              ticketId: summary.ticketId,
              strategy: intent.strategy,
            },
            actor: intent.actor,
            result: { ok: true, hash: selectedEncoded.ticket.hash },
          });
        } catch {
          // Resolution and archive are already durable.
        }
        return {
          status: "ok",
          revision: notice.revision,
          data: {
            conflictId: intent.conflictId,
            strategy: intent.strategy,
            ticket: selectedEncoded.ticket,
          },
          notice,
        };
      },
    );
  }

  #memberHierarchyValid(
    members: readonly Member[],
    memberId: string,
    reportsTo: string | undefined,
  ): boolean {
    if (reportsTo === undefined) {
      return true;
    }
    if (
      reportsTo === memberId ||
      !members.some((member) => member.id === reportsTo)
    ) {
      return false;
    }
    const parentById = new Map(
      members.map((member) => [
        member.id,
        member.id === memberId ? reportsTo : member.reportsTo,
      ]),
    );
    let cursor: string | undefined = reportsTo;
    const visited = new Set<string>([memberId]);
    while (cursor !== undefined) {
      if (visited.has(cursor)) {
        return false;
      }
      visited.add(cursor);
      cursor = parentById.get(cursor);
    }
    return true;
  }

  #orderMembers(members: readonly Member[]): Member[] {
    const ordered: Member[] = [];
    const emitted = new Set<string>();
    while (ordered.length < members.length) {
      const next = members
        .filter(
          (member) =>
            !emitted.has(member.id) &&
            (member.reportsTo === undefined ||
              emitted.has(member.reportsTo)),
        )
        .sort((left, right) => left.id.localeCompare(right.id));
      if (next.length === 0) {
        return [...members].sort((left, right) =>
          left.id.localeCompare(right.id),
        );
      }
      for (const member of next) {
        emitted.add(member.id);
        ordered.push(member);
      }
    }
    return ordered;
  }

  async #createMember(
    context: ProjectContext,
    intent: Extract<ProjectIntent, { type: "member.create" }>,
  ): Promise<ProjectOutcome> {
    const input = intent.member;
    if (
      !/^[A-Za-z0-9_-]{1,128}$/u.test(input.id) ||
      input.name.trim() === "" ||
      input.name.length > 512 ||
      (input.body !== undefined &&
        Buffer.byteLength(input.body, "utf8") > LIMITS.metadataBytes)
    ) {
      return this.#error(
        context,
        "MEMBER_INPUT_INVALID",
        "The Member fields are invalid or over their limits.",
      );
    }
    if (
      context.snapshot.members.some(
        (member) =>
          member.id.normalize("NFKC").toLocaleLowerCase("en-US") ===
          input.id.normalize("NFKC").toLocaleLowerCase("en-US"),
      )
    ) {
      return this.#error(
        context,
        "MEMBER_ALREADY_EXISTS",
        "A Member with this identity already exists.",
      );
    }
    if (
      !this.#memberHierarchyValid(
        context.snapshot.members,
        input.id,
        input.reportsTo,
      )
    ) {
      return this.#error(
        context,
        input.reportsTo === undefined
          ? "MEMBER_INPUT_INVALID"
          : "MEMBER_HIERARCHY_INVALID",
        "The requested Member hierarchy is invalid.",
      );
    }
    const metadata = input.metadata ?? {};
    try {
      assertBoundedJsonValue(metadata);
    } catch {
      return this.#error(
        context,
        "MEMBER_INPUT_INVALID",
        "The Member metadata is not safe structured data.",
      );
    }
    if (
      Object.keys(metadata).some((key) =>
        ["id", "name", "kind", "status", "reportsTo"].includes(key),
      )
    ) {
      return this.#error(
        context,
        "MEMBER_INPUT_INVALID",
        "Member metadata cannot override canonical fields.",
      );
    }
    const encoded = withMemberHash({
      id: input.id,
      name: input.name.trim(),
      kind: input.kind,
      ...(input.status === undefined ? {} : { status: input.status }),
      ...(input.reportsTo === undefined
        ? {}
        : { reportsTo: input.reportsTo }),
      body: input.body ?? "",
      hash: "",
      extensions: { ...metadata },
    });
    return await context.locks.withResources(
      [`member/${input.id}`],
      async () => {
        await commitAtomicTransaction({
          projectRoot: context.root,
          projectId: context.snapshot.projectId,
          recoveryStoreRoot: this.options.recoveryStoreRoot,
          recoveryCopyId: this.#randomId(),
          reason: "member-create",
          changes: [
            {
              relativePath: `.kanban/team/members/${input.id}.md`,
              content: encoded.source,
              expectedHash: hashBytes(new Uint8Array()),
            },
          ],
        });
        this.#markSelfWrites(context, [
          `.kanban/team/members/${input.id}.md`,
        ]);
        const notice = this.#publish(context, "member.created", input.id);
        context.snapshot = {
          ...context.snapshot,
          revision: notice.revision,
          members: this.#orderMembers([
            ...context.snapshot.members,
            encoded.member,
          ]),
        };
        try {
          await appendAuditReceipt(context.root, this.#now(), {
            verb: "member.create",
            args: { memberId: input.id, kind: input.kind },
            actor: intent.actor,
            result: { ok: true, hash: encoded.member.hash },
          });
        } catch {
          // Member state is already durable.
        }
        return {
          status: "ok",
          revision: notice.revision,
          data: encoded.member,
          notice,
        };
      },
    );
  }

  async #updateMember(
    context: ProjectContext,
    intent:
      | Extract<ProjectIntent, { type: "member.update" }>
      | Extract<ProjectIntent, { type: "member.retire" }>,
  ): Promise<ProjectOutcome> {
    const snapshotMember = context.snapshot.members.find(
      (member) => member.id === intent.memberId,
    );
    if (snapshotMember === undefined) {
      return this.#error(
        context,
        "MEMBER_NOT_FOUND",
        "The requested Member does not exist.",
      );
    }
    const patch =
      intent.type === "member.retire"
        ? ({ status: "retired" } as const)
        : intent.patch;
    const reportsTo =
      "reportsTo" in patch
        ? patch.reportsTo === null
          ? undefined
          : patch.reportsTo
        : snapshotMember.reportsTo;
    if (
      !this.#memberHierarchyValid(
        context.snapshot.members,
        intent.memberId,
        reportsTo,
      )
    ) {
      return this.#error(
        context,
        "MEMBER_HIERARCHY_CYCLE",
        "The requested update would create a cyclic or dangling hierarchy.",
      );
    }
    if (
      "name" in patch &&
      patch.name !== undefined &&
      (patch.name.trim() === "" || patch.name.length > 512)
    ) {
      return this.#error(
        context,
        "MEMBER_INPUT_INVALID",
        "The Member name is invalid.",
      );
    }
    if (
      "body" in patch &&
      patch.body !== undefined &&
      Buffer.byteLength(patch.body, "utf8") > LIMITS.metadataBytes
    ) {
      return this.#error(
        context,
        "MEMBER_INPUT_INVALID",
        "The Member body exceeds its size limit.",
      );
    }
    const metadata =
      "metadata" in patch && patch.metadata !== undefined
        ? patch.metadata
        : {};
    try {
      assertBoundedJsonValue(metadata);
    } catch {
      return this.#error(
        context,
        "MEMBER_INPUT_INVALID",
        "The Member metadata is not safe structured data.",
      );
    }
    const mayRevokeAgentBindings =
      intent.type === "member.update" && patch.kind === "human";
    return await context.locks.withResources(
      mayRevokeAgentBindings
        ? [`member/${intent.memberId}`, "agents-yaml"]
        : [`member/${intent.memberId}`],
      async () => {
        const relativePath = `.kanban/team/members/${intent.memberId}.md`;
        const source = await readUtf8Bounded(
          join(context.root, relativePath),
          LIMITS.metadataBytes,
        );
        const current = decodeMember(source, intent.memberId);
        if (current.hash !== intent.expectedHash) {
          return this.#error(
            context,
            "MEMBER_STALE_WRITE",
            "The Member changed after the caller's revision.",
            true,
            { memberId: intent.memberId },
          );
        }
        const next: Member = {
          ...current,
          ...("name" in patch && patch.name !== undefined
            ? { name: patch.name.trim() }
            : {}),
          ...("kind" in patch && patch.kind !== undefined
            ? { kind: patch.kind }
            : {}),
          ...("status" in patch && patch.status !== undefined
            ? { status: patch.status }
            : {}),
          ...("body" in patch && patch.body !== undefined
            ? { body: patch.body }
            : {}),
          ...(reportsTo === undefined ? { reportsTo: undefined } : { reportsTo }),
          extensions: {
            ...current.extensions,
            ...metadata,
          },
        } as Member;
        const encoded = withMemberHash(next);
        const revokesAgentBindings =
          current.kind === "agent" && next.kind === "human";
        const agentsPlan = revokesAgentBindings
          ? await planAgentsMemberBindingRemoval(
              context.root,
              intent.memberId,
            )
          : null;
        await commitAtomicTransaction({
          projectRoot: context.root,
          projectId: context.snapshot.projectId,
          recoveryStoreRoot: this.options.recoveryStoreRoot,
          recoveryCopyId: this.#randomId(),
          reason:
            intent.type === "member.retire"
              ? "member-retire"
              : "member-update",
          changes: [
            {
              relativePath,
              content: encoded.source,
              expectedHash: current.hash,
            },
            ...(agentsPlan === null
              ? []
              : [
                  {
                    relativePath: agentsPlan.relativePath,
                    content: agentsPlan.content,
                    expectedHash: agentsPlan.expectedHash,
                  },
                ]),
          ],
        });
        this.#markSelfWrites(context, [
          relativePath,
          ...(agentsPlan === null ? [] : [agentsPlan.relativePath]),
        ]);
        const notice = this.#publish(
          context,
          "member.updated",
          intent.memberId,
        );
        context.snapshot = {
          ...context.snapshot,
          revision: notice.revision,
          members: this.#orderMembers(
            context.snapshot.members.map((member) =>
              member.id === intent.memberId ? encoded.member : member,
            ),
          ),
          ...(agentsPlan === null
            ? {}
            : {
                agents: {
                  ...context.snapshot.agents,
                  memberBindings: context.snapshot.agents.memberBindings.filter(
                    (binding) => binding["memberId"] !== intent.memberId,
                  ),
                },
              }),
        };
        try {
          await appendAuditReceipt(context.root, this.#now(), {
            verb:
              intent.type === "member.retire"
                ? "member.retire"
                : "member.update",
            args: { memberId: intent.memberId },
            actor: intent.actor,
            result: { ok: true, hash: encoded.member.hash },
          });
        } catch {
          // Member state is already durable.
        }
        return {
          status: "ok",
          revision: notice.revision,
          data: encoded.member,
          notice,
        };
      },
    );
  }

  async #openSessionMetadata(
    context: ProjectContext,
    intent: Extract<ProjectIntent, { type: "session.metadata.open" }>,
  ): Promise<ProjectOutcome> {
    const input = intent.session;
    if (
      !validateSessionId(input.sessionId) ||
      input.label.trim() === "" ||
      input.label.length > 512 ||
      (input.ticketId !== null &&
        !/^[A-Za-z0-9_-]{1,128}$/u.test(input.ticketId)) ||
      (input.memberId !== null &&
        !/^[A-Za-z0-9_-]{1,128}$/u.test(input.memberId)) ||
      (input.runtimeId !== null &&
        !/^[a-z][a-z0-9_-]{0,63}$/u.test(input.runtimeId)) ||
      (input.kind === "ticket-bound" && input.ticketId === null) ||
      (input.kind === "agent-shell" && input.ticketId !== null)
    ) {
      return this.#error(
        context,
        "SESSION_INPUT_INVALID",
        "The Session metadata is invalid.",
      );
    }
    if (
      input.ticketId !== null &&
      !context.snapshot.tickets.some(
        (ticket) => ticket.id === input.ticketId,
      )
    ) {
      return this.#error(
        context,
        "TICKET_NOT_FOUND",
        "The Session Ticket does not exist.",
      );
    }
    return await context.locks.withResources(
      [`session/${input.sessionId}`],
      async () => {
        let existing;
        try {
          existing = await readSessionDocuments(
            context.root,
            input.sessionId,
          );
        } catch {
          return this.#error(
            context,
            "SESSION_INVALID",
            "Existing Session metadata is malformed and was not overwritten.",
          );
        }
        const now = this.#now().toISOString();
        const root = sessionRelativeRoot(input.sessionId);
        const meta: Record<string, JsonValue> = {
          ...(existing?.meta ?? {}),
          protocolVersion: 1,
          sessionId: input.sessionId,
          ticketId: input.ticketId,
          kind: input.kind,
          projectId: context.snapshot.projectId,
          memberId: input.memberId,
          runtimeId: input.runtimeId,
          profileId: input.profileId ?? null,
          label: input.label.trim(),
          startedAt:
            typeof existing?.meta["startedAt"] === "string"
              ? existing.meta["startedAt"]
              : now,
          lastActivityAt: now,
          closedAt: null,
          exitCode: null,
          exitSignal: null,
          state: "open",
          pinned: existing?.meta["pinned"] === true,
        };
        const state: Record<string, JsonValue> = {
          ...(existing?.state ?? {}),
          protocolVersion: 1,
          sessionId: input.sessionId,
          ticketId: input.ticketId,
          kind: input.kind,
          memberId: input.memberId,
          runtimeId: input.runtimeId,
          profileId: input.profileId ?? null,
          lastActivityAt: now,
          cwd:
            typeof existing?.state["cwd"] === "string"
              ? existing.state["cwd"]
              : ".",
          cols:
            typeof existing?.state["cols"] === "number"
              ? existing.state["cols"]
              : 120,
          rows:
            typeof existing?.state["rows"] === "number"
              ? existing.state["rows"]
              : 40,
          envFiltered:
            existing?.state["envFiltered"] !== undefined
              ? existing.state["envFiltered"]
              : {},
        };
        const changes: AtomicChange[] =
          [
            {
              relativePath: `${root}/meta.json`,
              content: encodeSessionDocument(meta),
              expectedHash:
                existing?.metaHash ?? hashBytes(new Uint8Array()),
            },
            {
              relativePath: `${root}/state.json`,
              content: encodeSessionDocument(state),
              expectedHash:
                existing?.stateHash ?? hashBytes(new Uint8Array()),
            },
          ];
        if (existing === null) {
          changes.push(
            {
              relativePath: `${root}/transcript.log`,
              content: new Uint8Array(),
              expectedHash: hashBytes(new Uint8Array()),
            },
            {
              relativePath: `${root}/events.ndjson`,
              content: "",
              expectedHash: hashBytes(new Uint8Array()),
            },
          );
        }
        await commitAtomicTransaction({
          projectRoot: context.root,
          projectId: context.snapshot.projectId,
          recoveryStoreRoot: this.options.recoveryStoreRoot,
          recoveryCopyId: this.#randomId(),
          reason:
            existing === null ? "session-open" : "session-resume",
          changes,
        });
        await appendFile(
          join(context.root, root, "events.ndjson"),
          `${JSON.stringify({
            timestamp: now,
            action:
              existing === null ? "session.opened" : "session.resumed",
          })}\n`,
          { encoding: "utf8", flag: "a" },
        );
        this.#markSelfWrites(context, [
          `${root}/meta.json`,
          `${root}/state.json`,
          `${root}/events.ndjson`,
          ...(existing === null ? [`${root}/transcript.log`] : []),
        ]);
        const summary = summarizeSession(meta);
        const notice = this.#publish(
          context,
          "session.updated",
          input.sessionId,
        );
        context.snapshot = {
          ...context.snapshot,
          revision: notice.revision,
          sessions: [
            ...context.snapshot.sessions.filter(
              (session) => session.sessionId !== input.sessionId,
            ),
            summary,
          ].sort((left, right) =>
            right.lastActivityAt.localeCompare(left.lastActivityAt),
          ),
        };
        try {
          await appendAuditReceipt(context.root, this.#now(), {
            verb:
              existing === null ? "session.open" : "session.resume",
            args: {
              sessionId: input.sessionId,
              ticketId: input.ticketId,
              runtimeId: input.runtimeId,
            },
            actor: intent.actor,
            result: { ok: true, state: "open" },
          });
        } catch {
          // Session metadata is already durable.
        }
        return {
          status: "ok",
          revision: notice.revision,
          data: summary,
          notice,
        };
      },
    );
  }

  async #touchSessionMetadata(
    context: ProjectContext,
    intent: Extract<ProjectIntent, { type: "session.metadata.touch" }>,
  ): Promise<ProjectOutcome> {
    if (
      !validateSessionId(intent.sessionId) ||
      (intent.cols !== undefined &&
        (!Number.isInteger(intent.cols) ||
          intent.cols < 1 ||
          intent.cols > 1_000)) ||
      (intent.rows !== undefined &&
        (!Number.isInteger(intent.rows) ||
          intent.rows < 1 ||
          intent.rows > 1_000))
    ) {
      return this.#error(
        context,
        "SESSION_INPUT_INVALID",
        "The Session update is invalid.",
      );
    }
    return await context.locks.withResources(
      [`session/${intent.sessionId}`],
      async () => {
        let current;
        try {
          current = await readSessionDocuments(
            context.root,
            intent.sessionId,
          );
        } catch {
          current = null;
        }
        if (current === null) {
          return this.#error(
            context,
            "SESSION_NOT_FOUND",
            "The Session metadata does not exist.",
          );
        }
        const now = this.#now().toISOString();
        const meta = { ...current.meta, lastActivityAt: now };
        const state = {
          ...current.state,
          lastActivityAt: now,
          ...(intent.cols === undefined ? {} : { cols: intent.cols }),
          ...(intent.rows === undefined ? {} : { rows: intent.rows }),
        };
        const root = sessionRelativeRoot(intent.sessionId);
        await commitAtomicTransaction({
          projectRoot: context.root,
          projectId: context.snapshot.projectId,
          recoveryStoreRoot: this.options.recoveryStoreRoot,
          recoveryCopyId: this.#randomId(),
          reason: "session-touch",
          changes: [
            {
              relativePath: `${root}/meta.json`,
              content: encodeSessionDocument(meta),
              expectedHash: current.metaHash,
            },
            {
              relativePath: `${root}/state.json`,
              content: encodeSessionDocument(state),
              expectedHash: current.stateHash,
            },
          ],
        });
        this.#markSelfWrites(context, [
          `${root}/meta.json`,
          `${root}/state.json`,
        ]);
        const summary = summarizeSession(meta);
        const notice = this.#publish(
          context,
          "session.updated",
          intent.sessionId,
        );
        context.snapshot = {
          ...context.snapshot,
          revision: notice.revision,
          sessions: context.snapshot.sessions
            .map((session) =>
              session.sessionId === intent.sessionId ? summary : session,
            )
            .sort((left, right) =>
              right.lastActivityAt.localeCompare(left.lastActivityAt),
            ),
        };
        return {
          status: "ok",
          revision: notice.revision,
          data: summary,
          notice,
        };
      },
    );
  }

  async #closeSessionMetadata(
    context: ProjectContext,
    intent: Extract<ProjectIntent, { type: "session.metadata.close" }>,
  ): Promise<ProjectOutcome> {
    if (
      !validateSessionId(intent.sessionId) ||
      (intent.exitCode !== null &&
        (!Number.isInteger(intent.exitCode) ||
          intent.exitCode < -1 ||
          intent.exitCode > 65535)) ||
      (intent.exitSignal !== undefined &&
        intent.exitSignal !== null &&
        intent.exitSignal.length > 64)
    ) {
      return this.#error(
        context,
        "SESSION_INPUT_INVALID",
        "The Session close metadata is invalid.",
      );
    }
    return await context.locks.withResources(
      [`session/${intent.sessionId}`],
      async () => {
        let current;
        try {
          current = await readSessionDocuments(
            context.root,
            intent.sessionId,
          );
        } catch {
          current = null;
        }
        if (current === null) {
          return this.#error(
            context,
            "SESSION_NOT_FOUND",
            "The Session metadata does not exist.",
          );
        }
        if (current.meta["state"] === "closed") {
          return {
            status: "ok",
            revision: context.snapshot.revision,
            data: summarizeSession(current.meta),
          };
        }
        const now = this.#now().toISOString();
        const meta = {
          ...current.meta,
          lastActivityAt: now,
          closedAt: now,
          exitCode: intent.exitCode,
          exitSignal: intent.exitSignal ?? null,
          state: "closed",
        };
        const state = { ...current.state, lastActivityAt: now };
        const root = sessionRelativeRoot(intent.sessionId);
        await commitAtomicTransaction({
          projectRoot: context.root,
          projectId: context.snapshot.projectId,
          recoveryStoreRoot: this.options.recoveryStoreRoot,
          recoveryCopyId: this.#randomId(),
          reason: "session-close",
          changes: [
            {
              relativePath: `${root}/meta.json`,
              content: encodeSessionDocument(meta),
              expectedHash: current.metaHash,
            },
            {
              relativePath: `${root}/state.json`,
              content: encodeSessionDocument(state),
              expectedHash: current.stateHash,
            },
          ],
        });
        await appendFile(
          join(context.root, root, "events.ndjson"),
          `${JSON.stringify({
            timestamp: now,
            action: "session.closed",
            exitCode: intent.exitCode,
            exitSignal: intent.exitSignal ?? null,
          })}\n`,
          { encoding: "utf8", flag: "a" },
        );
        this.#markSelfWrites(context, [
          `${root}/meta.json`,
          `${root}/state.json`,
          `${root}/events.ndjson`,
        ]);
        const summary = summarizeSession(meta);
        const notice = this.#publish(
          context,
          "session.updated",
          intent.sessionId,
        );
        context.snapshot = {
          ...context.snapshot,
          revision: notice.revision,
          sessions: context.snapshot.sessions.map((session) =>
            session.sessionId === intent.sessionId ? summary : session,
          ),
        };
        try {
          await appendAuditReceipt(context.root, this.#now(), {
            verb: "session.close",
            args: { sessionId: intent.sessionId },
            actor: intent.actor,
            result: {
              ok: true,
              state: "closed",
              exitCode: intent.exitCode,
            },
          });
        } catch {
          // Session metadata is already durable.
        }
        return {
          status: "ok",
          revision: notice.revision,
          data: summary,
          notice,
        };
      },
    );
  }

  public async open(input: OpenProject): Promise<OpenedProject> {
    let root: string;
    try {
      root = await canonicalizeApprovedRoot(input.root);
    } catch {
      return {
        status: "refused",
        diagnostics: [
          diagnostic(
            "PROJECT_ROOT_REFUSED",
            "security",
            ".",
            "Refused a Project root that could not be safely resolved.",
          ),
        ],
      };
    }

    const boardPath = join(root, ".kanban", "board.json");
    const ticketsPath = join(root, "tickets");
    const diagnostics: ProjectDiagnostic[] = [];
    let board = null;
    const tickets: Ticket[] = [];
    const ticketSources = new Map<string, string>();

    try {
      await recoverInterruptedTrashJournals(root);
      await assertAuthoritativePath(root, boardPath);
      const boardSource = await readUtf8Bounded(
        boardPath,
        LIMITS.metadataBytes,
      );
      let document = parseBoardDocument(boardSource);

      await assertAuthoritativePath(root, ticketsPath, true);
      let ticketEntries: Dirent[];
      try {
        ticketEntries = await readdir(ticketsPath, { withFileTypes: true });
      } catch (error) {
        if (
          error instanceof Error &&
          "code" in error &&
          error.code === "ENOENT"
        ) {
          ticketEntries = [];
        } else {
          throw error;
        }
      }
      if (ticketEntries.length > LIMITS.projectEntries) {
        throw new Error("PROJECT_ENTRY_LIMIT");
      }
      const identities = new Set<string>();
      for (const entry of ticketEntries) {
        if (!entry.name.endsWith(".md")) {
          continue;
        }
        const path = join(ticketsPath, entry.name);
        const stem = parse(entry.name).name;
        try {
          await assertAuthoritativePath(root, path);
          const metadata = await lstat(path);
          if (!metadata.isFile()) {
            throw new Error("TICKET_NOT_REGULAR");
          }
          const identity = stem.normalize("NFKC").toLocaleLowerCase("en-US");
          if (identities.has(identity)) {
            throw new Error("TICKET_ID_COLLISION");
          }
          identities.add(identity);
          const source = await readUtf8Bounded(path, LIMITS.ticketBytes);
          const decoded = decodeTicket(source, stem, this.#now());
          tickets.push(decoded.ticket);
          ticketSources.set(stem, source);
          diagnostics.push(...decoded.diagnostics);
        } catch (error) {
          const code =
            error instanceof Error && error.message !== ""
              ? error.message
              : "TICKET_CANONICAL_INVALID";
          diagnostics.push(
            diagnostic(
              code.startsWith("TICKET_") ? code : "TICKET_CANONICAL_INVALID",
              code.includes("LIMIT")
                ? "limit"
                : code.includes("SYMLINK")
                  ? "security"
                  : "corrupt",
              `tickets/${entry.name}`,
              "Preserved the ambiguous Ticket and exposed only safely decoded records in Recovery Mode.",
            ),
          );
        }
      }
      if (!diagnostics.some((item) => !item.mutationAllowed)) {
        const fromVersion =
          document.version === 6 || document.version === 7
            ? document.version
            : null;
        if (fromVersion !== null) {
          document = migrateBoardToV8(document, tickets);
        }
        board = normalizeV8Board(document);
        const knownColumns = new Set(
          board.columns.map((column) => column.id),
        );
        const invalidTickets = tickets.filter(
          (ticket) => !knownColumns.has(ticket.status),
        );
        if (
          invalidTickets.length > 0 &&
          !knownColumns.has("__uncategorized")
        ) {
          document.columns.push({
            id: "__uncategorized",
            name: "Uncategorized",
            order: 999,
          });
          board = normalizeV8Board(document);
        }
        if (fromVersion !== null || invalidTickets.length > 0) {
          const recoveryCopyId = this.#randomId();
          const changes: AtomicChange[] =
            [
              {
                relativePath: ".kanban/board.json",
                content: encodeBoardDocument(document),
                expectedHash: hashBytes(boardSource),
              },
            ];
          for (const invalid of invalidTickets) {
            const index = tickets.findIndex(
              (ticket) => ticket.id === invalid.id,
            );
            const repaired = withEncodedHash({
              ...invalid,
              status: "__uncategorized",
              modified: this.#now().toISOString(),
            });
            if (index >= 0) {
              tickets[index] = repaired.ticket;
            }
            changes.push({
              relativePath: `tickets/${invalid.id}.md`,
              content: repaired.source,
              expectedHash: hashBytes(ticketSources.get(invalid.id)!),
            });
          }
          const encoded = encodeBoardDocument(document);
          await commitAtomicTransaction({
            projectRoot: root,
            projectId: projectIdentity(root),
            recoveryStoreRoot: this.options.recoveryStoreRoot,
            recoveryCopyId,
            reason:
              fromVersion === null
                ? "invalid-status-repair"
                : "board-migration",
            changes,
          });
          if (fromVersion !== null) {
            diagnostics.push({
              code: `BOARD_MIGRATED_V${String(fromVersion)}_TO_V8`,
              severity: "info",
              classification: "repair",
              relativePath: ".kanban/board.json",
              action: `Migrated a recognized version-${String(fromVersion)} Board to version 8.`,
              mutationAllowed: true,
              sourceHash: hashBytes(boardSource),
              recoveryCopyId,
            });
          }
          if (invalidTickets.length > 0) {
            diagnostics.push({
              code: "TICKET_STATUS_REPAIRED",
              severity: "info",
              classification: "repair",
              relativePath: "tickets",
              action:
                "Moved invalid Ticket statuses into one synthetic Uncategorized Column.",
              mutationAllowed: true,
              recoveryCopyId,
              count: invalidTickets.length,
            });
          }
          await appendFile(
            join(root, ".kanban", "audit.ndjson"),
            `${JSON.stringify({
              ts: this.#now().toISOString(),
              kpShimVersion: "open-kanban/1",
              verb:
                fromVersion === null
                  ? "project.compatibility-repair"
                  : "project.migrate",
              args: {
                ...(fromVersion === null
                  ? {}
                  : { fromVersion, toVersion: 8 }),
                repairedTicketCount: invalidTickets.length,
              },
              actor: { kind: "system" },
              machineId: null,
              sessionId: null,
              result: { ok: true, hash: hashBytes(encoded) },
            })}\n`,
            { encoding: "utf8", flag: "a" },
          );
        }
      } else if (document.version === 8) {
        board = normalizeV8Board(document);
      }
    } catch (error) {
      const code =
        error instanceof Error && error.message !== ""
          ? error.message
          : "PROJECT_CANONICAL_INVALID";
      diagnostics.push(
        diagnostic(
          code.includes("SYMLINK") || code.includes("PATH_ESCAPE")
            ? "AUTHORITATIVE_PATH_REFUSED"
            : code.startsWith("BOARD_") ||
            code.startsWith("TICKET_") ||
            code.endsWith("_LIMIT")
            ? code
            : "PROJECT_CANONICAL_INVALID",
          code.includes("SYMLINK") || code.includes("PATH_ESCAPE")
            ? "security"
            : code.includes("LIMIT")
              ? "limit"
              : "corrupt",
          code.startsWith("BOARD_") ? ".kanban/board.json" : "tickets",
          "Entered Recovery Mode without changing canonical Project files.",
        ),
      );
    }

    const token = this.#randomId();
    const capability = Object.freeze({ token });
    const projectId = projectIdentity(root);
    if (board === null || diagnostics.some((item) => !item.mutationAllowed)) {
      this.#contexts.set(token, {
        root,
        snapshot: {
          projectId,
          revision: 0,
          board:
            board ??
            ({
              version: 8,
              columns: [],
              tagColors: {},
              fieldDefinitions: [],
              displaySettings: {},
              sprints: [],
              epics: [],
              ganttConfig: {},
              extensions: {},
            } as const),
          tickets,
          comments: [],
          activity: [],
          members: [],
          sessions: [],
          leases: [],
          conflicts: [],
          machines: [],
          agents: {
            status: "missing",
            version: null,
            runtimes: [],
            memberBindings: [],
          },
          diagnostics,
          mutationAllowed: false,
        },
        idempotency: new Map(),
        notices: [],
        locks: new ResourceLockManager(),
        subscribers: new Set(),
        watcher: null,
        watcherReady: null,
        selfWrites: new Map(),
      });
      return {
        status: "recovery",
        capability,
        snapshot: {
          projectId,
          revision: 0,
          board,
          tickets,
          diagnostics,
          mutationAllowed: false,
        },
        diagnostics,
      };
    }

    const sortedTickets = tickets.sort((left, right) => {
      const status = left.status.localeCompare(right.status);
      return status === 0 ? left.rank.localeCompare(right.rank) : status;
    });
    const optional = await loadOptionalProjectData(
      root,
      sortedTickets,
      this.#now(),
    );
    diagnostics.push(...optional.diagnostics);
    const snapshot: ProjectSnapshot = {
      projectId,
      revision: 0,
      board,
      tickets: sortedTickets,
      comments: optional.comments,
      activity: optional.activity,
      members: optional.members,
      sessions: optional.sessions,
      leases: optional.leases,
      conflicts: optional.conflicts,
      machines: optional.machines,
      agents: optional.agents,
      diagnostics,
      mutationAllowed: true,
    };
    this.#contexts.set(token, {
      root,
      snapshot,
      idempotency: new Map(),
      notices: [],
      locks: new ResourceLockManager(),
      subscribers: new Set(),
      watcher: null,
      watcherReady: null,
      selfWrites: new Map(),
    });
    return { status: "opened", capability, snapshot, diagnostics };
  }

  public async perform(
    capability: ProjectCapability,
    intent: ProjectIntent,
  ): Promise<ProjectOutcome> {
    const context = this.#contexts.get(capability.token);
    if (context === undefined) {
      return {
        status: "error",
        revision: 0,
        error: {
          code: "CAPABILITY_INVALID",
          message: "The Project capability is invalid or expired.",
          retryable: false,
          correlationId: this.#randomId(),
        },
      };
    }
    if (intent.type === "project.snapshot") {
      return {
        status: "ok",
        revision: context.snapshot.revision,
        data: context.snapshot,
      };
    }
    if (intent.type === "activity.list") {
      return {
        status: "ok",
        revision: context.snapshot.revision,
        data:
          intent.ticketId === undefined
            ? context.snapshot.activity
            : context.snapshot.activity.filter(
                (entry) => entry.ticketId === intent.ticketId,
              ),
      };
    }
    if (intent.type === "attachment.list") {
      const ticket = context.snapshot.tickets.find(
        (item) => item.id === intent.ticketId,
      );
      if (ticket === undefined) {
        return this.#error(
          context,
          "TICKET_NOT_FOUND",
          "The attachment Ticket does not exist.",
        );
      }
      return {
        status: "ok",
        revision: context.snapshot.revision,
        data: ticket.attachments,
      };
    }
    const collection =
      intent.type === "member.list"
        ? context.snapshot.members
        : intent.type === "session.list"
          ? context.snapshot.sessions
          : intent.type === "conflict.list"
            ? context.snapshot.conflicts
            : intent.type === "lease.list"
              ? context.snapshot.leases
              : intent.type === "machine.list"
                ? context.snapshot.machines
                : intent.type === "agents.list"
                  ? context.snapshot.agents
                  : undefined;
    if (collection !== undefined) {
      return {
        status: "ok",
        revision: context.snapshot.revision,
        data: collection,
      };
    }
    if (!context.snapshot.mutationAllowed) {
      return {
        status: "error",
        revision: context.snapshot.revision,
        error: {
          code: "PROJECT_READ_ONLY",
          message: "Canonical mutation is disabled while the Project is in Recovery Mode.",
          retryable: false,
          correlationId: this.#randomId(),
        },
      };
    }
    if ("requestId" in intent) {
      if (
        intent.requestId.length < 1 ||
        intent.requestId.length > 256 ||
        intent.actor.machineId.length < 1 ||
        intent.actor.machineId.length > 256
      ) {
        return this.#error(
          context,
          "INTENT_INPUT_INVALID",
          "The mutation request metadata is invalid.",
        );
      }
      const fingerprint = this.#fingerprintIntent(intent);
      const previous = context.idempotency.get(intent.requestId);
      if (previous !== undefined) {
        if (previous.fingerprint !== fingerprint) {
          return this.#error(
            context,
            "IDEMPOTENCY_KEY_REUSED",
            "The request ID was already used for different input.",
          );
        }
        return previous.outcome;
      }
      let outcome: ProjectOutcome;
      if (intent.type === "ticket.create") {
        outcome = await this.#createTicket(context, intent);
      } else if (
        intent.type === "ticket.update" ||
        intent.type === "ticket.move"
      ) {
        outcome = await this.#updateTicket(context, intent);
      } else if (
        intent.type === "ticket.link.add" ||
        intent.type === "ticket.link.remove"
      ) {
        outcome = await this.#changeTicketLink(context, intent);
      } else if (intent.type === "ticket.soft-delete") {
        outcome = await this.#softDeleteTicket(context, intent);
      } else if (intent.type === "ticket.restore") {
        outcome = await this.#restoreTicket(context, intent);
      } else if (intent.type === "attachment.add") {
        outcome = await this.#addAttachment(context, intent);
      } else if (intent.type === "attachment.remove") {
        outcome = await this.#removeAttachment(context, intent);
      } else if (intent.type === "lease.acquire") {
        outcome = await this.#acquireLease(context, intent);
      } else if (intent.type === "lease.release") {
        outcome = await this.#releaseLease(context, intent);
      } else if (intent.type === "conflict.resolve") {
        outcome = await this.#resolveConflict(context, intent);
      } else if (intent.type === "member.create") {
        outcome = await this.#createMember(context, intent);
      } else if (
        intent.type === "member.update" ||
        intent.type === "member.retire"
      ) {
        outcome = await this.#updateMember(context, intent);
      } else if (intent.type === "session.metadata.open") {
        outcome = await this.#openSessionMetadata(context, intent);
      } else if (intent.type === "session.metadata.touch") {
        outcome = await this.#touchSessionMetadata(context, intent);
      } else if (intent.type === "session.metadata.close") {
        outcome = await this.#closeSessionMetadata(context, intent);
      } else {
        outcome = this.#error(
          context,
          "INTENT_NOT_IMPLEMENTED",
          "The requested Project operation is unavailable.",
        );
      }
      context.idempotency.set(intent.requestId, { fingerprint, outcome });
      return outcome;
    }
    return {
      status: "error",
      revision: context.snapshot.revision,
      error: {
        code: "INTENT_NOT_IMPLEMENTED",
        message: "The requested Project operation is unavailable.",
        retryable: false,
        correlationId: this.#randomId(),
      },
    };
  }

  public async *observe(
    capability: ProjectCapability,
    after: number,
    signal: AbortSignal,
  ): AsyncIterable<ProjectNotice> {
    const context = this.#contexts.get(capability.token);
    if (context === undefined || signal.aborted) {
      return;
    }
    const queue = new NoticeQueue();
    context.subscribers.add(queue);
    const close = (): void => {
      queue.close();
      context.subscribers.delete(queue);
      if (context.subscribers.size === 0 && context.watcher !== null) {
        void context.watcher.close();
        context.watcher = null;
        context.watcherReady = null;
      }
    };
    signal.addEventListener("abort", close, { once: true });
    let cursor = after;
    try {
      await this.#ensureWatcher(context);
      for (const notice of context.notices) {
        if (notice.revision > cursor) {
          cursor = notice.revision;
          yield notice;
        }
      }
      while (!signal.aborted) {
        const notice = await queue.next();
        if (notice === null) {
          return;
        }
        if (notice.revision <= cursor) {
          continue;
        }
        cursor = notice.revision;
        yield notice;
      }
    } finally {
      signal.removeEventListener("abort", close);
      close();
    }
  }
}
