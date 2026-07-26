export type JsonScalar = boolean | number | string | null;
export type JsonValue =
  | JsonScalar
  | JsonValue[]
  | { [key: string]: JsonValue };

export type DiagnosticClassification =
  | "corrupt"
  | "limit"
  | "repair"
  | "security"
  | "unavailable"
  | "unsupported";

export type DiagnosticSeverity = "info" | "warning" | "error";

export interface ProjectDiagnostic {
  readonly code: string;
  readonly severity: DiagnosticSeverity;
  readonly classification: DiagnosticClassification;
  readonly relativePath: string;
  readonly action: string;
  readonly mutationAllowed: boolean;
  readonly field?: string;
  readonly sourceHash?: string;
  readonly recoveryCopyId?: string;
  readonly count?: number;
}

export interface Column {
  readonly id: string;
  readonly name: string;
  readonly order: number;
  readonly color?: string;
  readonly extensions: Readonly<Record<string, JsonValue>>;
}

export interface FieldDefinition {
  readonly id: string;
  readonly yamlKey: string;
  readonly name: string;
  readonly dataType: string;
  readonly builtIn: boolean;
  readonly order: number;
  readonly visible: boolean;
  readonly showOnCard: boolean;
  readonly options?: readonly JsonValue[];
  readonly defaultValue?: JsonValue;
  readonly linkProfiles?: readonly JsonValue[];
  readonly scope?: string;
  readonly extensions: Readonly<Record<string, JsonValue>>;
}

export interface Sprint {
  readonly id: string;
  readonly name: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly color: string;
  readonly created: string;
  readonly extensions: Readonly<Record<string, JsonValue>>;
}

export interface Epic {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly description: string;
  readonly targetDate: string;
  readonly icon: JsonValue;
  readonly iconColor: JsonValue;
  readonly created: string;
  readonly extensions: Readonly<Record<string, JsonValue>>;
}

export interface Board {
  readonly version: 8;
  readonly columns: readonly Column[];
  readonly tagColors: Readonly<Record<string, string>>;
  readonly fieldDefinitions: readonly FieldDefinition[];
  readonly displaySettings: Readonly<Record<string, JsonValue>>;
  readonly sprints: readonly Sprint[];
  readonly epics: readonly Epic[];
  readonly ganttConfig: Readonly<Record<string, JsonValue>>;
  readonly extensions: Readonly<Record<string, JsonValue>>;
}

export type TicketPriority =
  | "none"
  | "low"
  | "medium"
  | "high"
  | "critical";
export type TicketType = "task" | "bug" | "feature" | "story" | "spike";
export type TicketLinkType =
  | "blocks"
  | "relates_to"
  | "duplicates"
  | "parent";

export interface TicketLink {
  readonly targetId: string;
  readonly type: TicketLinkType;
  readonly isInverse?: true;
}

export interface TicketAttachment {
  readonly id: string;
  readonly filename: string;
  readonly mimeType: string;
  readonly size: number;
  readonly created: string;
  readonly extensions: Readonly<Record<string, JsonValue>>;
}

export interface TicketSubtask {
  readonly id: string;
  readonly title: string;
  readonly done: boolean;
  readonly description?: string;
  readonly assignee?: string;
  readonly dueDate?: string;
  readonly created?: string;
  readonly extensions: Readonly<Record<string, JsonValue>>;
}

export interface Ticket {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly rank: string;
  readonly assignee: string;
  readonly tags: readonly string[];
  readonly created: string;
  readonly type: TicketType;
  readonly priority: TicketPriority;
  readonly body: string;
  readonly hash: string;
  readonly dueDate?: string;
  readonly startDate?: string;
  readonly sprint?: string;
  readonly epic?: string;
  readonly icon?: string;
  readonly iconColor?: string;
  readonly modified?: string;
  readonly modifiedBy?: string;
  readonly completedAt?: string;
  readonly attachments: readonly TicketAttachment[];
  readonly links: readonly TicketLink[];
  readonly subtasks: readonly TicketSubtask[];
  readonly customFields: Readonly<Record<string, JsonValue>>;
  readonly extensions: Readonly<Record<string, JsonValue>>;
}

export interface CommentRecord {
  readonly ticketId: string;
  readonly available: boolean;
  readonly records: readonly Readonly<Record<string, JsonValue>>[];
}

export interface ActivityEntry {
  readonly ticketId: string;
  readonly timestamp: string;
  readonly action: string;
  readonly field?: string | null;
  readonly data: Readonly<Record<string, JsonValue>>;
}

export interface Member {
  readonly id: string;
  readonly name: string;
  readonly kind: "human" | "agent";
  readonly status?: "active" | "paused" | "retired";
  readonly reportsTo?: string;
  readonly body: string;
  readonly hash: string;
  readonly extensions: Readonly<Record<string, JsonValue>>;
}

export interface SessionMetadata {
  readonly sessionId: string;
  readonly ticketId: string | null;
  readonly kind: "ticket-bound" | "agent-shell";
  readonly memberId: string | null;
  readonly runtimeId: string | null;
  readonly lastActivityAt: string;
  readonly state: "open" | "closed" | "suspended" | "archived";
  readonly pinned: boolean;
  readonly extensions: Readonly<Record<string, JsonValue>>;
}

export interface LeaseHolder {
  readonly memberId?: string;
  readonly machineId: string;
  readonly sessionId?: string;
}

export interface Lease {
  readonly resource: string;
  readonly holder: LeaseHolder;
  readonly acquiredAt: string;
  readonly expiresAt: string;
  readonly ttlSeconds: number;
}

export interface ConflictSummary {
  readonly id: string;
  readonly ticketId: string;
  readonly detectedAt: string;
  readonly localHash: string;
  readonly remoteHash: string;
  readonly resolution: JsonValue;
}

export interface Machine {
  readonly id: string;
  readonly platform: string;
  readonly arch: string;
  readonly lastSeenAt: string;
  readonly labels: readonly string[];
}

export interface AgentsRegistry {
  readonly status: "missing" | "available" | "disabled";
  readonly version: number | null;
  readonly runtimes: readonly Readonly<Record<string, JsonValue>>[];
  readonly memberBindings: readonly Readonly<Record<string, JsonValue>>[];
}

export interface ProjectSnapshot {
  readonly projectId: string;
  readonly revision: number;
  readonly board: Board;
  readonly tickets: readonly Ticket[];
  readonly comments: readonly CommentRecord[];
  readonly activity: readonly ActivityEntry[];
  readonly members: readonly Member[];
  readonly sessions: readonly SessionMetadata[];
  readonly leases: readonly Lease[];
  readonly conflicts: readonly ConflictSummary[];
  readonly machines: readonly Machine[];
  readonly agents: AgentsRegistry;
  readonly diagnostics: readonly ProjectDiagnostic[];
  readonly mutationAllowed: boolean;
}

export interface RecoverySnapshot {
  readonly projectId: string;
  readonly revision: number;
  readonly board: Board | null;
  readonly tickets: readonly Ticket[];
  readonly diagnostics: readonly ProjectDiagnostic[];
  readonly mutationAllowed: false;
}

export interface ProjectCapability {
  readonly token: string;
}

export interface OpenProject {
  readonly root: string;
}

export type OpenedProject =
  | {
      readonly status: "opened";
      readonly capability: ProjectCapability;
      readonly snapshot: ProjectSnapshot;
      readonly diagnostics: readonly ProjectDiagnostic[];
    }
  | {
      readonly status: "recovery";
      readonly capability: ProjectCapability;
      readonly snapshot: RecoverySnapshot;
      readonly diagnostics: readonly ProjectDiagnostic[];
    }
  | {
      readonly status: "refused";
      readonly diagnostics: readonly ProjectDiagnostic[];
    };

export type ProjectCursor = number;

export interface ProjectNotice {
  readonly revision: number;
  readonly type:
    | "project.opened"
    | "project.repaired"
    | "project.external-change"
    | "ticket.created"
    | "ticket.updated"
    | "ticket.deleted"
    | "ticket.restored"
    | "ticket.links-changed"
    | "attachment.added"
    | "attachment.removed"
    | "member.created"
    | "member.updated"
    | "session.updated"
    | "lease.changed"
    | "conflict.created"
    | "conflict.resolved";
  readonly entityId?: string;
  readonly correlationId: string;
}

export interface ProjectActor {
  readonly memberId?: string;
  readonly machineId: string;
  readonly sessionId?: string;
}

export type TicketPatch = Partial<
  Pick<
    Ticket,
    | "assignee"
    | "body"
    | "completedAt"
    | "dueDate"
    | "epic"
    | "icon"
    | "iconColor"
    | "modifiedBy"
    | "priority"
    | "rank"
    | "sprint"
    | "startDate"
    | "status"
    | "tags"
    | "title"
    | "type"
  >
>;

interface MutationIntent {
  readonly requestId: string;
  readonly actor: ProjectActor;
}

export type ProjectIntent =
  | { readonly type: "project.snapshot" }
  | { readonly type: "activity.list"; readonly ticketId?: string }
  | { readonly type: "attachment.list"; readonly ticketId: string }
  | { readonly type: "member.list" }
  | { readonly type: "session.list" }
  | { readonly type: "conflict.list" }
  | { readonly type: "lease.list" }
  | { readonly type: "machine.list" }
  | { readonly type: "agents.list" }
  | (MutationIntent & {
      readonly type: "ticket.create";
      readonly ticket: {
        readonly id: string;
        readonly title: string;
        readonly status: string;
        readonly body?: string;
        readonly rank?: string;
        readonly assignee?: string;
        readonly tags?: readonly string[];
        readonly type?: TicketType;
        readonly priority?: TicketPriority;
      };
    })
  | (MutationIntent & {
      readonly type: "ticket.update";
      readonly ticketId: string;
      readonly expectedHash: string;
      readonly patch: TicketPatch;
    })
  | (MutationIntent & {
      readonly type: "ticket.move";
      readonly ticketId: string;
      readonly expectedHash: string;
      readonly status: string;
      readonly rank: string;
    })
  | (MutationIntent & {
      readonly type: "ticket.soft-delete";
      readonly ticketId: string;
      readonly expectedHash: string;
    })
  | (MutationIntent & {
      readonly type: "ticket.restore";
      readonly ticketId: string;
    })
  | (MutationIntent & {
      readonly type: "ticket.link.add";
      readonly from: string;
      readonly to: string;
      readonly linkType: TicketLinkType;
      readonly expectedFromHash: string;
      readonly expectedToHash: string;
    })
  | (MutationIntent & {
      readonly type: "ticket.link.remove";
      readonly from: string;
      readonly to: string;
      readonly linkType: TicketLinkType;
      readonly expectedFromHash: string;
      readonly expectedToHash: string;
    })
  | (MutationIntent & {
      readonly type: "attachment.add";
      readonly ticketId: string;
      readonly expectedHash: string;
      readonly attachmentId: string;
      readonly filename: string;
      readonly mimeType: string;
      readonly content: Uint8Array;
    })
  | (MutationIntent & {
      readonly type: "attachment.remove";
      readonly ticketId: string;
      readonly expectedHash: string;
      readonly attachmentId: string;
    })
  | (MutationIntent & {
      readonly type: "lease.acquire";
      readonly resource: string;
      readonly ttlSeconds?: number;
    })
  | (MutationIntent & {
      readonly type: "lease.release";
      readonly resource: string;
      readonly force?: boolean;
      readonly reason?: string;
    })
  | (MutationIntent & {
      readonly type: "member.create";
      readonly member: {
        readonly id: string;
        readonly name: string;
        readonly kind: "human" | "agent";
        readonly status?: "active" | "paused" | "retired";
        readonly reportsTo?: string;
        readonly body?: string;
        readonly metadata?: Readonly<Record<string, JsonValue>>;
      };
    })
  | (MutationIntent & {
      readonly type: "member.update";
      readonly memberId: string;
      readonly expectedHash: string;
      readonly patch: {
        readonly name?: string;
        readonly kind?: "human" | "agent";
        readonly status?: "active" | "paused" | "retired";
        readonly reportsTo?: string | null;
        readonly body?: string;
        readonly metadata?: Readonly<Record<string, JsonValue>>;
      };
    })
  | (MutationIntent & {
      readonly type: "member.retire";
      readonly memberId: string;
      readonly expectedHash: string;
    })
  | (MutationIntent & {
      readonly type: "session.metadata.open";
      readonly session: {
        readonly sessionId: string;
        readonly ticketId: string | null;
        readonly kind: "ticket-bound" | "agent-shell";
        readonly memberId: string | null;
        readonly runtimeId: string | null;
        readonly profileId?: string | null;
        readonly label: string;
      };
    })
  | (MutationIntent & {
      readonly type: "session.metadata.touch";
      readonly sessionId: string;
      readonly cols?: number;
      readonly rows?: number;
    })
  | (MutationIntent & {
      readonly type: "session.metadata.close";
      readonly sessionId: string;
      readonly exitCode: number | null;
      readonly exitSignal?: string | null;
    })
  | (MutationIntent & {
      readonly type: "conflict.resolve";
      readonly conflictId: string;
      readonly strategy: "current" | "rejected" | "merged";
      readonly expectedTicketHash: string;
      readonly mergedPatch?: TicketPatch;
    });

export interface ProjectError {
  readonly code: string;
  readonly message: string;
  readonly retryable: boolean;
  readonly correlationId: string;
  readonly details?: Readonly<Record<string, JsonValue>>;
}

export type ProjectOutcome =
  | {
      readonly status: "ok";
      readonly revision: number;
      readonly data: unknown;
      readonly notice?: ProjectNotice;
    }
  | {
      readonly status: "conflict";
      readonly revision: number;
      readonly error: ProjectError;
      readonly data: { readonly conflictId: string };
    }
  | {
      readonly status: "error";
      readonly revision: number;
      readonly error: ProjectError;
    };

export interface ProjectEngine {
  open(input: OpenProject): Promise<OpenedProject>;
  perform(
    capability: ProjectCapability,
    intent: ProjectIntent,
  ): Promise<ProjectOutcome>;
  observe(
    capability: ProjectCapability,
    after: ProjectCursor,
    signal: AbortSignal,
  ): AsyncIterable<ProjectNotice>;
}
