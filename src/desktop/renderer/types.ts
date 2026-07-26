export type ViewId =
  | "board"
  | "list"
  | "calendar"
  | "notes"
  | "gantt"
  | "team"
  | "graph";

export type Priority = "critical" | "high" | "medium" | "low" | "none";
export type TicketType = "task" | "bug" | "feature" | "story" | "spike";
export type MemberKind = "human" | "agent";
export type SessionState =
  | "idle"
  | "running"
  | "suspended"
  | "closed"
  | "failed"
  | "needs-attention";

export interface ProjectIdentity {
  id: string;
  name: string;
  isQuickStart: boolean;
  recovery: null | {
    diagnostics: string[];
    sourcePreserved: boolean;
  };
  cloudProvider: "local" | "icloud" | "onedrive" | "dropbox" | "google-drive";
}

export interface Column {
  id: string;
  title: string;
  color: string;
  order: number;
  collapsed: boolean;
}

export interface TicketComment {
  id: string;
  authorId: string;
  body: string;
  createdAt: string;
}

export interface Subtask {
  id: string;
  title: string;
  done: boolean;
  assigneeId: string | null;
  dueDate: string | null;
}

export interface Attachment {
  id: string;
  name: string;
  mediaType: string;
  size: number;
}

export interface TicketLink {
  targetId: string;
  type: "blocks" | "relates_to" | "duplicates" | "parent";
  isInverse?: boolean;
}

export interface Ticket {
  id: string;
  title: string;
  body: string;
  columnId: string;
  rank: string;
  priority: Priority;
  type: TicketType;
  assigneeId: string | null;
  tags: string[];
  startDate: string | null;
  dueDate: string | null;
  completedAt: string | null;
  sprintId: string | null;
  epicId: string | null;
  icon: string;
  watched: boolean;
  muted: boolean;
  lockedBy: string | null;
  revision: string;
  createdAt: string;
  updatedAt: string;
  subtasks: Subtask[];
  comments: TicketComment[];
  attachments: Attachment[];
  links: TicketLink[];
  customFields: Record<string, string | number | boolean | null>;
}

export interface Member {
  id: string;
  name: string;
  kind: MemberKind;
  role: string;
  mandate: string;
  reportsTo: string | null;
  initials: string;
  status: "active" | "retired" | "quarantined";
  skills: string[];
}

export interface SessionSummary {
  id: string;
  ticketId: string | null;
  memberId: string | null;
  runtimeId: string;
  title: string;
  state: SessionState;
  transcript: string[];
  pinned: boolean;
  lastSeenAt: string;
}

export interface Conflict {
  id: string;
  ticketId: string;
  localBody: string;
  remoteBody: string;
  createdAt: string;
}

export interface Sprint {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  color: string;
}

export interface Epic {
  id: string;
  name: string;
  description: string;
  color: string;
  targetDate: string | null;
}

export interface Runtime {
  id: string;
  name: string;
  status: "found" | "not-found" | "too-old" | "off-path" | "failed";
  version: string | null;
  recommended: boolean;
}

export interface Machine {
  id: string;
  name: string;
  thisDevice: boolean;
  lastSeenAt: string;
  leaseCount: number;
}

export interface CustomField {
  id: string;
  name: string;
  yamlKey: string;
  type: "text" | "number" | "date" | "dropdown" | "tag";
  visible: boolean;
  showOnCard: boolean;
  options: string[];
  builtIn: boolean;
}

export interface DisplayProfile {
  id: string;
  name: string;
  initials: string;
  linkedMemberId: string | null;
}

export interface NotificationItem {
  id: string;
  title: string;
  detail: string;
  createdAt: string;
  read: boolean;
  kind: "activity" | "alert";
}

export interface ActivityEntry {
  id: string;
  ticketId: string | null;
  actorId: string | null;
  summary: string;
  createdAt: string;
}

export interface ProjectSettings {
  theme: "dark" | "light" | "system";
  accent: "coral" | "mint" | "violet" | "amber";
  density: "compact" | "comfortable" | "spacious";
  highContrast: boolean;
  reduceMotion: boolean;
  locale: "en-US" | "en-GB";
  defaultView: ViewId;
  enabledViews: ViewId[];
  notesGrouping: "status" | "tag" | "none";
  ganttScale: "day" | "week" | "month";
  showWeekends: boolean;
  attachmentPreviews: boolean;
  confetti: boolean;
  notificationsEnabled: boolean;
  onlyAssignedNotifications: boolean;
  osNotificationBanners: boolean;
  dueLeadTime: "none" | "15m" | "1h" | "4h" | "1d" | "2d";
  dueTime: string;
  widgetEnabled: boolean;
  widgetMaxTickets: number;
  projectLogo: string | null;
  bodyFont: "sans" | "serif" | "mono";
  shortcuts: Record<string, string>;
}

export interface ProjectSnapshot {
  capability: ProjectCapability;
  cursor: number;
  revision: string;
  project: ProjectIdentity;
  columns: Column[];
  tickets: Ticket[];
  members: Member[];
  sessions: SessionSummary[];
  conflicts: Conflict[];
  sprints: Sprint[];
  epics: Epic[];
  runtimes: Runtime[];
  machines: Machine[];
  fields: CustomField[];
  profiles: DisplayProfile[];
  notifications: NotificationItem[];
  activity: ActivityEntry[];
  settings: ProjectSettings;
}

export type SafeErrorCode =
  | "PERMISSION_DENIED"
  | "LOAD_TIMEOUT"
  | "PICKER_CANCELLED"
  | "PROJECT_NOT_FOUND"
  | "CONFLICT"
  | "LEASE_BUSY"
  | "VALIDATION"
  | "UNAVAILABLE"
  | "INTERNAL";

export interface SafeError {
  code: SafeErrorCode;
  title: string;
  message: string;
  correlationId: string;
}

export type ProjectOpenResult =
  | { status: "ok"; snapshot: ProjectSnapshot }
  | { status: "cancelled" }
  | { status: "error"; error: SafeError };

export type BootstrapResult = {
  active: ProjectSnapshot | null;
  recents: Array<{ id: string; name: string; locationHint: string }>;
  resumableQuickStart: boolean;
};

export type ProjectIntent =
  | {
      type: "ticket.create";
      requestId: string;
      title: string;
      columnId: string;
      startDate?: string;
    }
  | {
      type: "ticket.update";
      requestId: string;
      ticketId: string;
      expectedRevision: string;
      patch: Partial<
        Pick<
          Ticket,
          | "title"
          | "body"
          | "columnId"
          | "priority"
          | "type"
          | "assigneeId"
          | "tags"
          | "startDate"
          | "dueDate"
          | "sprintId"
          | "epicId"
          | "icon"
          | "watched"
          | "muted"
        >
      >;
    }
  | {
      type: "ticket.move";
      requestId: string;
      ticketId: string;
      columnId: string;
      position: "before" | "after" | "first" | "last";
      anchorTicketId?: string;
    }
  | {
      type: "ticket.bulkUpdate";
      requestId: string;
      ticketIds: string[];
      patch: Partial<Pick<Ticket, "columnId" | "priority" | "epicId" | "icon">>;
    }
  | { type: "ticket.duplicate"; requestId: string; ticketId: string }
  | { type: "ticket.softDelete"; requestId: string; ticketIds: string[] }
  | {
      type: "ticket.subtask.add";
      requestId: string;
      ticketId: string;
      title: string;
    }
  | {
      type: "ticket.subtask.toggle";
      requestId: string;
      ticketId: string;
      subtaskId: string;
    }
  | {
      type: "ticket.comment.add";
      requestId: string;
      ticketId: string;
      body: string;
    }
  | {
      type: "ticket.attachment.selectAndAttach";
      requestId: string;
      ticketId: string;
    }
  | {
      type: "ticket.attachment.remove";
      requestId: string;
      ticketId: string;
      attachmentId: string;
    }
  | {
      type: "ticket.link.add";
      requestId: string;
      ticketId: string;
      targetId: string;
      relationship: TicketLink["type"];
    }
  | {
      type: "column.create";
      requestId: string;
      title: string;
    }
  | {
      type: "column.update";
      requestId: string;
      columnId: string;
      patch: Partial<Pick<Column, "title" | "color" | "collapsed">>;
    }
  | {
      type: "member.create";
      requestId: string;
      member: Pick<Member, "name" | "kind" | "role" | "mandate" | "reportsTo">;
    }
  | {
      type: "member.reparent";
      requestId: string;
      memberId: string;
      reportsTo: string | null;
    }
  | {
      type: "field.create";
      requestId: string;
      field: Pick<
        CustomField,
        "name" | "yamlKey" | "type" | "visible" | "showOnCard" | "options"
      >;
    }
  | { type: "field.delete"; requestId: string; fieldId: string }
  | {
      type: "profile.create";
      requestId: string;
      name: string;
    }
  | {
      type: "settings.update";
      requestId: string;
      patch: Partial<ProjectSettings>;
    }
  | {
      type: "notification.markRead";
      requestId: string;
      notificationIds: string[];
    }
  | {
      type: "conflict.resolve";
      requestId: string;
      conflictId: string;
      strategy: "local" | "remote" | "merged";
      mergedBody?: string;
    }
  | {
      type: "project.export";
      requestId: string;
      format:
        | "markdown-bundle"
        | "obsidian-vault"
        | "json"
        | "csv"
        | "jira-csv";
      scope: "all" | "current-view" | "selected";
      ticketIds: string[];
      includeAttachments: boolean;
      includeComments: boolean;
      includeActivity: boolean;
    }
  | {
      type: "team.export";
      requestId: string;
      format: "png" | "svg";
    }
  | { type: "runtime.detect"; requestId: string }
  | { type: "sync.refresh"; requestId: string }
  | { type: "sync.apply"; requestId: string }
  | { type: "widget.sync"; requestId: string }
  | { type: "lease.forceRelease"; requestId: string; machineId: string }
  | { type: "project.promoteQuickStart"; requestId: string }
  | { type: "history.undo"; requestId: string }
  | { type: "history.redo"; requestId: string }
  | { type: "project.reload"; requestId: string };

export type ProjectOutcome =
  | { status: "ok"; snapshot?: ProjectSnapshot; message?: string }
  | { status: "cancelled" }
  | { status: "conflict"; error: SafeError }
  | { status: "rejected"; error: SafeError };

export interface ProjectNotice {
  cursor: number;
  snapshot: ProjectSnapshot;
  reason: string;
}

export interface SessionLaunchIntent {
  runtimeId: string;
  memberId: string | null;
  ticketId: string | null;
  plainShellConfirmed: boolean;
}

export interface ProjectCapability {
  token: string;
}

export interface SessionHandle {
  token: string;
}

export interface SessionNotice {
  sequence: number;
  state: SessionState;
  text: string;
}

export type SessionControl =
  | "suspend"
  | "resume"
  | "stop"
  | "restart"
  | "pin"
  | "unpin";

export interface RendererClient {
  readonly version: 1;
  readonly project: {
    bootstrap(): Promise<BootstrapResult>;
    selectAndOpen(): Promise<ProjectOpenResult>;
    create(name: string): Promise<ProjectOpenResult>;
    quickStart(): Promise<ProjectOpenResult>;
    cancelLoad(): Promise<void>;
    close(input: { capability: ProjectCapability }): Promise<void>;
    perform(input: {
      capability: ProjectCapability;
      intent: ProjectIntent;
    }): Promise<ProjectOutcome>;
    subscribe(
      input: { capability: ProjectCapability; after: number },
      listener: (notice: ProjectNotice) => void,
    ): () => void;
  };
  readonly session: {
    launch(input: {
      projectCapability: ProjectCapability;
      intent: SessionLaunchIntent;
    }): Promise<{ status: "ok"; handle: SessionHandle } | { status: "rejected"; error: SafeError }>;
    attach(
      input: { handle: SessionHandle },
      listener: (notice: SessionNotice) => void,
    ): () => void;
    control(input: {
      handle: SessionHandle;
      action: SessionControl;
    }): Promise<{ status: "ok" } | { status: "rejected"; error: SafeError }>;
  };
  readonly system: {
    selectExportDestination(input: {
      suggestedName: string;
      kind: string;
    }): Promise<{ status: "ok"; grant: ProjectCapability } | { status: "cancelled" }>;
    reveal(input: { grant: ProjectCapability }): Promise<{ status: "ok" }>;
    openExternal(input: { url: string }): Promise<{ status: "ok" } | { status: "rejected" }>;
    window(input: {
      action: "minimize" | "toggle-maximize" | "restore" | "close";
    }): Promise<void>;
    widgetSupport(): Promise<{ supported: boolean; reason: string }>;
  };
}

export interface DemoInspection {
  performed: ProjectIntent[];
  sessionControls: SessionControl[];
  openedExternalUrls: string[];
}

export interface DemoRendererClient extends RendererClient {
  inspect(): DemoInspection;
}

export function createRequestId(prefix: string): string {
  const random =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}-${random}`;
}
