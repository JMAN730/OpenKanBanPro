import { createDemoSnapshot } from "./demo-data";
import type {
  DemoInspection,
  DemoRendererClient,
  ProjectIntent,
  ProjectNotice,
  ProjectOpenResult,
  ProjectSnapshot,
  SafeError,
  SessionControl,
  SessionNotice,
  Ticket,
} from "../types";

export interface DemoClientOptions {
  startOpen?: boolean;
  seedConflict?: boolean;
  recoveryMode?: boolean;
  openFailure?: "permission-denied" | "timeout";
}

function rejected(message: string): SafeError {
  return {
    code: "VALIDATION",
    title: "That change was not applied",
    message,
    correlationId: "demo-validation",
  };
}

function nextRevision(snapshot: ProjectSnapshot): void {
  snapshot.cursor += 1;
  snapshot.revision = `project-rev-${snapshot.cursor}`;
}

function successMessageFor(intent: ProjectIntent): string {
  switch (intent.type) {
    case "project.export":
      return "Export saved";
    case "ticket.update":
      return "Ticket saved";
    case "ticket.move":
      return "Ticket moved";
    case "ticket.bulkUpdate":
      return `${intent.ticketIds.length} tickets moved`;
    case "ticket.create":
      return "Ticket created";
    case "ticket.duplicate":
      return "Ticket duplicated";
    case "ticket.softDelete":
      return "Ticket deleted";
    case "ticket.subtask.add":
      return "Subtask added";
    case "ticket.subtask.toggle":
      return "Subtask updated";
    case "ticket.comment.add":
      return "Comment added";
    case "ticket.attachment.selectAndAttach":
      return "Attachment added";
    case "ticket.attachment.remove":
      return "Attachment removed";
    case "ticket.link.add":
      return "Relationship added";
    case "settings.update":
      return "Settings updated";
    case "project.promoteQuickStart":
      return "Project saved";
    case "history.undo":
      return "Change undone";
    case "history.redo":
      return "Change redone";
    case "project.reload":
      return "Project reloaded";
    default:
      return "Change saved";
  }
}

function mutate(snapshot: ProjectSnapshot, intent: ProjectIntent): void {
  const findTicket = (id: string): Ticket | undefined =>
    snapshot.tickets.find((item) => item.id === id);

  switch (intent.type) {
    case "ticket.create": {
      const now = new Date().toISOString();
      snapshot.tickets.push({
        id: `tkt_${intent.requestId.slice(-8)}`,
        title: intent.title,
        body: "",
        columnId: intent.columnId,
        rank: `z${snapshot.tickets.length}`,
        priority: "none",
        type: "task",
        assigneeId: null,
        tags: [],
        startDate: intent.startDate ?? null,
        dueDate: null,
        completedAt: null,
        sprintId: null,
        epicId: null,
        icon: "circle",
        watched: false,
        muted: false,
        lockedBy: null,
        revision: "rev-1",
        createdAt: now,
        updatedAt: now,
        subtasks: [],
        comments: [],
        attachments: [],
        links: [],
        customFields: {},
      });
      break;
    }
    case "ticket.update": {
      const item = findTicket(intent.ticketId);
      if (item) {
        Object.assign(item, intent.patch);
        item.revision = `rev-${snapshot.cursor + 1}`;
        item.updatedAt = new Date().toISOString();
      }
      break;
    }
    case "ticket.move": {
      const item = findTicket(intent.ticketId);
      if (item) {
        item.columnId = intent.columnId;
        item.rank = `${intent.position}-${snapshot.cursor}`;
      }
      break;
    }
    case "ticket.bulkUpdate": {
      for (const id of intent.ticketIds) {
        const item = findTicket(id);
        if (item) Object.assign(item, intent.patch);
      }
      break;
    }
    case "ticket.duplicate": {
      const item = findTicket(intent.ticketId);
      if (item) {
        const copy = structuredClone(item);
        copy.id = `${item.id}_copy_${snapshot.cursor}`;
        copy.title = `${item.title} copy`;
        copy.revision = "rev-1";
        snapshot.tickets.push(copy);
      }
      break;
    }
    case "ticket.softDelete":
      snapshot.tickets = snapshot.tickets.filter(
        (item) => !intent.ticketIds.includes(item.id),
      );
      break;
    case "ticket.subtask.add": {
      const item = findTicket(intent.ticketId);
      item?.subtasks.push({
        id: `sub_${snapshot.cursor}_${item.subtasks.length}`,
        title: intent.title,
        done: false,
        assigneeId: null,
        dueDate: null,
      });
      break;
    }
    case "ticket.subtask.toggle": {
      const subtask = findTicket(intent.ticketId)?.subtasks.find(
        (item) => item.id === intent.subtaskId,
      );
      if (subtask) subtask.done = !subtask.done;
      break;
    }
    case "ticket.comment.add": {
      const item = findTicket(intent.ticketId);
      item?.comments.push({
        id: `cmt_${snapshot.cursor}_${item.comments.length}`,
        authorId: "mem_maya",
        body: intent.body,
        createdAt: new Date().toISOString(),
      });
      break;
    }
    case "ticket.attachment.selectAndAttach": {
      const item = findTicket(intent.ticketId);
      item?.attachments.push({
        id: `att_${snapshot.cursor}_${item.attachments.length}`,
        name: "local-notes.txt",
        mediaType: "text/plain",
        size: 1_248,
      });
      break;
    }
    case "ticket.attachment.remove": {
      const item = findTicket(intent.ticketId);
      if (item) {
        item.attachments = item.attachments.filter(
          (attachment) => attachment.id !== intent.attachmentId,
        );
      }
      break;
    }
    case "ticket.link.add": {
      const item = findTicket(intent.ticketId);
      if (
        item &&
        !item.links.some(
          (link) =>
            link.targetId === intent.targetId &&
            link.type === intent.relationship,
        )
      ) {
        item.links.push({
          targetId: intent.targetId,
          type: intent.relationship,
        });
      }
      break;
    }
    case "column.create":
      snapshot.columns.push({
        id: `col_${snapshot.cursor}`,
        title: intent.title,
        color: "#7d8294",
        collapsed: false,
        order: snapshot.columns.length,
      });
      break;
    case "column.update": {
      const column = snapshot.columns.find((item) => item.id === intent.columnId);
      if (column) Object.assign(column, intent.patch);
      break;
    }
    case "member.create": {
      const names = intent.member.name
        .split(/\s+/)
        .map((part) => part.slice(0, 1))
        .join("")
        .slice(0, 2)
        .toUpperCase();
      snapshot.members.push({
        id: `mem_${snapshot.cursor}`,
        ...intent.member,
        initials: names,
        status: "active",
        skills: [],
      });
      break;
    }
    case "member.reparent": {
      const member = snapshot.members.find((item) => item.id === intent.memberId);
      if (member) member.reportsTo = intent.reportsTo;
      break;
    }
    case "field.create":
      snapshot.fields.push({
        id: `field_${snapshot.cursor}`,
        ...intent.field,
        builtIn: false,
      });
      break;
    case "field.delete":
      snapshot.fields = snapshot.fields.filter(
        (field) => field.id !== intent.fieldId || field.builtIn,
      );
      break;
    case "profile.create": {
      const initials = intent.name
        .split(/\s+/u)
        .map((part) => part[0] ?? "")
        .join("")
        .slice(0, 2)
        .toUpperCase();
      snapshot.profiles.push({
        id: `prf_${snapshot.cursor}`,
        name: intent.name,
        initials,
        linkedMemberId: null,
      });
      break;
    }
    case "settings.update":
      Object.assign(snapshot.settings, intent.patch);
      break;
    case "notification.markRead":
      for (const notification of snapshot.notifications) {
        if (intent.notificationIds.includes(notification.id)) {
          notification.read = true;
        }
      }
      break;
    case "conflict.resolve": {
      const conflict = snapshot.conflicts.find(
        (item) => item.id === intent.conflictId,
      );
      if (conflict) {
        const item = findTicket(conflict.ticketId);
        if (item) {
          item.body =
            intent.strategy === "local"
              ? conflict.localBody
              : intent.strategy === "remote"
                ? conflict.remoteBody
                : (intent.mergedBody ?? conflict.localBody);
        }
      }
      snapshot.conflicts = snapshot.conflicts.filter(
        (item) => item.id !== intent.conflictId,
      );
      break;
    }
    case "project.export":
    case "team.export":
    case "runtime.detect":
    case "sync.refresh":
    case "sync.apply":
    case "widget.sync":
    case "lease.forceRelease":
    case "project.promoteQuickStart":
      if (intent.type === "project.promoteQuickStart") {
        snapshot.project.isQuickStart = false;
      }
      break;
    case "history.undo":
    case "history.redo":
    case "project.reload":
      break;
  }
  nextRevision(snapshot);
}

export function createDemoRendererClient(
  options: DemoClientOptions = {},
): DemoRendererClient {
  const snapshot = createDemoSnapshot(options);
  let active = options.startOpen ?? false;
  const performed: ProjectIntent[] = [];
  const sessionControls: SessionControl[] = [];
  const openedExternalUrls: string[] = [];
  const projectListeners = new Set<(notice: ProjectNotice) => void>();
  const sessionListeners = new Set<(notice: SessionNotice) => void>();
  let sessionSequence = 0;

  const publish = (reason: string): void => {
    const notice = {
      cursor: snapshot.cursor,
      snapshot: structuredClone(snapshot),
      reason,
    };
    for (const listener of projectListeners) listener(notice);
  };

  const openResult = (): ProjectOpenResult => {
    if (options.openFailure === "permission-denied") {
      return {
        status: "error",
        error: {
          code: "PERMISSION_DENIED",
          title: "Open Kanban could not read this project",
          message:
            "Check folder permissions or choose another project. No project files were changed.",
          correlationId: "demo-open-permission",
        },
      };
    }
    if (options.openFailure === "timeout") {
      return {
        status: "error",
        error: {
          code: "LOAD_TIMEOUT",
          title: "This project took too long to load",
          message:
            "Make cloud files available offline, then try again. Partial project data was not opened.",
          correlationId: "demo-open-timeout",
        },
      };
    }
    active = true;
    return { status: "ok", snapshot: structuredClone(snapshot) };
  };

  const client: DemoRendererClient = {
    version: 1,
    project: {
      bootstrap() {
        return Promise.resolve({
          active: active ? structuredClone(snapshot) : null,
          recents: [
            {
              id: snapshot.project.id,
              name: snapshot.project.name,
              locationHint: "Local project",
            },
          ],
          resumableQuickStart: true,
        });
      },
      selectAndOpen() {
        return Promise.resolve(openResult());
      },
      create(name: string) {
        snapshot.project.name = name;
        return Promise.resolve(openResult());
      },
      quickStart() {
        const result = openResult();
        if (result.status === "ok") {
          snapshot.project.isQuickStart = true;
          result.snapshot.project.isQuickStart = true;
        }
        return Promise.resolve(result);
      },
      cancelLoad() {
        return Promise.resolve();
      },
      close() {
        active = false;
        return Promise.resolve();
      },
      perform({ intent }) {
        performed.push(structuredClone(intent));
        if (snapshot.project.recovery) {
          return Promise.resolve({
            status: "rejected",
            error: rejected("Recovery mode is read-only."),
          });
        }
        mutate(snapshot, intent);
        publish(intent.type);
        return Promise.resolve({
          status: "ok",
          snapshot: structuredClone(snapshot),
          message: successMessageFor(intent),
        });
      },
      subscribe(_input, listener) {
        projectListeners.add(listener);
        return () => projectListeners.delete(listener);
      },
    },
    session: {
      launch({ intent }) {
        if (!snapshot.runtimes.some((runtime) => runtime.id === intent.runtimeId)) {
          return Promise.resolve({
            status: "rejected",
            error: rejected("Choose an available trusted runtime."),
          });
        }
        const handle = {
          token: `eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee${snapshot.cursor % 10}`,
        };
        const newSession = {
          id: handle.token,
          ticketId: intent.ticketId,
          memberId: intent.memberId,
          runtimeId: intent.runtimeId,
          title: "Secure local session",
          state: "running" as const,
          transcript: ["Session ready"],
          pinned: false,
          lastSeenAt: new Date().toISOString(),
        };
        snapshot.sessions.push(newSession);
        nextRevision(snapshot);
        publish("session.launch");
        queueMicrotask(() => {
          sessionSequence += 1;
          for (const listener of sessionListeners) {
            listener({
              sequence: sessionSequence,
              state: "running",
              text: "Session ready",
            });
          }
        });
        return Promise.resolve({ status: "ok", handle });
      },
      attach(_input, listener) {
        sessionListeners.add(listener);
        return () => sessionListeners.delete(listener);
      },
      control({ handle, action }) {
        sessionControls.push(action);
        const session = snapshot.sessions.find((item) => item.id === handle.token);
        if (session) {
          session.state =
            action === "suspend"
              ? "suspended"
              : action === "resume" || action === "restart"
                ? "running"
                : action === "stop"
                  ? "closed"
                  : session.state;
          nextRevision(snapshot);
          publish(`session.${action}`);
        }
        return Promise.resolve({ status: "ok" });
      },
    },
    system: {
      selectExportDestination() {
        return Promise.resolve({
          status: "ok",
          grant: {
            token:
              "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
          },
        });
      },
      reveal() {
        return Promise.resolve({ status: "ok" });
      },
      openExternal({ url }) {
        if (!/^https?:|^mailto:/u.test(url)) {
          return Promise.resolve({ status: "rejected" });
        }
        openedExternalUrls.push(url);
        return Promise.resolve({ status: "ok" });
      },
      window() {
        return Promise.resolve();
      },
      widgetSupport() {
        return Promise.resolve({
          supported: false,
          reason:
            "Widgets are available only in verified, packaged macOS builds.",
        });
      },
    },
    inspect(): DemoInspection {
      return {
        performed: structuredClone(performed),
        sessionControls: [...sessionControls],
        openedExternalUrls: [...openedExternalUrls],
      };
    },
  };

  return client;
}
