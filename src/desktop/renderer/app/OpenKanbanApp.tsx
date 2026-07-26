import { AlertTriangle, Check, Info, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { BulkBar } from "../components/BulkBar";
import { FilterBar, type TicketFilters } from "../components/FilterBar";
import {
  ConflictDialog,
  ExportDialog,
  NotificationPanel,
  SessionsPanel,
} from "../components/OperationalPanels";
import { ProjectLauncher } from "../components/ProjectLauncher";
import { SearchPalette } from "../components/SearchPalette";
import { SettingsDialog } from "../components/SettingsDialog";
import { ShellHeader } from "../components/ShellHeader";
import {
  CreateTicketDialog,
  TicketDetailsDialog,
} from "../components/TicketDialogs";
import { BoardView } from "../views/BoardView";
import { CalendarView } from "../views/CalendarView";
import { GanttView } from "../views/GanttView";
import { GraphView } from "../views/GraphView";
import { ListView } from "../views/ListView";
import { NotesView } from "../views/NotesView";
import { TeamView } from "../views/TeamView";
import { useProjectController } from "./useProjectController";
import type {
  ProjectIntent,
  ProjectSettings,
  RendererClient,
  Ticket,
  TicketLink,
  ViewId,
} from "../types";
import { createRequestId } from "../types";

interface OpenKanbanAppProps {
  client: RendererClient;
}

interface ToastState {
  id: number;
  kind: "success" | "info" | "warning";
  message: string;
  action?: {
    label: string;
    run: () => void;
  };
}

const emptyFilters: TicketFilters = {
  query: "",
  priority: "all",
  assigneeId: "all",
  tag: "",
};

function visibleTickets(tickets: Ticket[], filters: TicketFilters): Ticket[] {
  const query = filters.query.trim().toLocaleLowerCase();
  const tag = filters.tag.trim().replace(/^#/u, "").toLocaleLowerCase();
  return tickets.filter((ticket) => {
    if (
      query &&
      !`${ticket.title} ${ticket.body} ${ticket.id} ${ticket.tags.join(" ")}`
        .toLocaleLowerCase()
        .includes(query)
    )
      return false;
    if (filters.priority !== "all" && ticket.priority !== filters.priority)
      return false;
    if (
      filters.assigneeId === "unassigned" &&
      ticket.assigneeId !== null
    )
      return false;
    if (
      filters.assigneeId !== "all" &&
      filters.assigneeId !== "unassigned" &&
      ticket.assigneeId !== filters.assigneeId
    )
      return false;
    return !tag || ticket.tags.some((item) => item.toLocaleLowerCase().includes(tag));
  });
}

export function OpenKanbanApp({ client }: OpenKanbanAppProps) {
  const controller = useProjectController(client);
  const snapshot = controller.snapshot;
  const [activeView, setActiveView] = useState<ViewId>("board");
  const [filters, setFilters] = useState<TicketFilters>(emptyFilters);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [ticketId, setTicketId] = useState<string | null>(null);
  const [notesTicketId, setNotesTicketId] = useState<string | null>(null);
  const [creatingTicket, setCreatingTicket] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [conflictsOpen, setConflictsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [zen, setZen] = useState(false);
  const [toasts, setToasts] = useState<ToastState[]>([]);
  const tickets = useMemo(
    () => (snapshot ? visibleTickets(snapshot.tickets, filters) : []),
    [filters, snapshot],
  );

  const toast = useCallback(
    (
      message: string,
      kind: ToastState["kind"] = "success",
      action?: ToastState["action"],
    ): void => {
      const id = Date.now() + Math.round(Math.random() * 1000);
      const next: ToastState = action
        ? { id, message, kind, action }
        : { id, message, kind };
      setToasts((current) => [...current.slice(-2), next]);
      globalThis.setTimeout(() => {
        setToasts((current) => current.filter((item) => item.id !== id));
      }, 5_000);
    },
    [],
  );

  const perform = useCallback(
    async (intent: ProjectIntent, success?: string): Promise<boolean> => {
      const outcome = await controller.perform(intent);
      if (outcome.ok && (success || outcome.message)) {
        toast(success ?? outcome.message ?? "Change saved");
      } else if (!outcome.ok && outcome.message) {
        toast(outcome.message, "warning");
      }
      return outcome.ok;
    },
    [controller, toast],
  );

  useEffect(() => {
    if (!snapshot) return;
    setActiveView((current) =>
      snapshot.settings.enabledViews.includes(current)
        ? current
        : snapshot.settings.defaultView,
    );
  }, [snapshot?.project.id]);

  useEffect(() => {
    if (!snapshot) return;
    setSelectedIds((current) => {
      const existing = new Set(snapshot.tickets.map((item) => item.id));
      return new Set([...current].filter((id) => existing.has(id)));
    });
    if (ticketId && !snapshot.tickets.some((ticket) => ticket.id === ticketId)) {
      setTicketId(null);
    }
  }, [snapshot, ticketId]);

  const setView = useCallback((view: ViewId): void => {
    setZen(false);
    setActiveView(view);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const modifier = event.metaKey || event.ctrlKey;
      if (modifier && event.key.toLocaleLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen(true);
      } else if (modifier && event.key === ",") {
        event.preventDefault();
        setSettingsOpen(true);
      } else if (
        modifier &&
        event.shiftKey &&
        event.key.toLocaleLowerCase() === "n"
      ) {
        event.preventDefault();
        if (!snapshot?.project.recovery) setCreatingTicket(true);
      } else if (
        modifier &&
        event.shiftKey &&
        event.key.toLocaleLowerCase() === "m" &&
        activeView === "notes"
      ) {
        event.preventDefault();
        setZen((value) => !value);
      } else if (modifier && event.key.toLocaleLowerCase() === "z") {
        const target = event.target;
        if (
          target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          (target instanceof HTMLElement && target.isContentEditable)
        )
          return;
        event.preventDefault();
        void perform({
          type: event.shiftKey ? "history.redo" : "history.undo",
          requestId: createRequestId("history"),
        });
      } else if (modifier && /^[1-7]$/u.test(event.key)) {
        const views: ViewId[] = [
          "board",
          "list",
          "calendar",
          "notes",
          "gantt",
          "team",
          "graph",
        ];
        const view = views[Number(event.key) - 1];
        if (view && snapshot?.settings.enabledViews.includes(view)) {
          event.preventDefault();
          setView(view);
        }
      } else if (event.key === "Escape") {
        setSearchOpen(false);
      }
    };
    globalThis.addEventListener("keydown", onKeyDown);
    return () => globalThis.removeEventListener("keydown", onKeyDown);
  }, [activeView, perform, setView, snapshot]);

  if (!snapshot || controller.phase !== "project") {
    return (
      <ProjectLauncher
        error={controller.error}
        onCancel={() => void controller.cancelLoad()}
        onCreate={(name) => void controller.create(name)}
        onOpen={() => void controller.open()}
        onQuickStart={() => void controller.quickStart()}
        onRetry={controller.retry}
        phase={
          controller.phase === "project"
            ? "launcher"
            : controller.phase
        }
        recents={controller.recents}
        resumableQuickStart={controller.resumableQuickStart}
      />
    );
  }

  const selectedTicket = snapshot.tickets.find((item) => item.id === ticketId);

  const createTicket = (
    title: string,
    columnId: string,
    startDate?: string,
  ): void => {
    const intent: ProjectIntent = startDate
      ? {
          type: "ticket.create",
          requestId: createRequestId("ticket-create"),
          title,
          columnId,
          startDate,
        }
      : {
          type: "ticket.create",
          requestId: createRequestId("ticket-create"),
          title,
          columnId,
        };
    void perform(intent, "Ticket created");
  };

  const updateTicket = async (
    ticket: Ticket,
    draft: Partial<Ticket>,
  ): Promise<boolean> => {
    return perform(
      {
        type: "ticket.update",
        requestId: createRequestId("ticket-update"),
        ticketId: ticket.id,
        expectedRevision: ticket.revision,
        patch: {
          title: draft.title ?? ticket.title,
          body: draft.body ?? ticket.body,
          columnId: draft.columnId ?? ticket.columnId,
          priority: draft.priority ?? ticket.priority,
          type: draft.type ?? ticket.type,
          assigneeId:
            draft.assigneeId === undefined
              ? ticket.assigneeId
              : draft.assigneeId,
          tags: draft.tags ?? ticket.tags,
          startDate:
            draft.startDate === undefined ? ticket.startDate : draft.startDate,
          dueDate:
            draft.dueDate === undefined ? ticket.dueDate : draft.dueDate,
          sprintId:
            draft.sprintId === undefined ? ticket.sprintId : draft.sprintId,
          epicId: draft.epicId === undefined ? ticket.epicId : draft.epicId,
          icon: draft.icon ?? ticket.icon,
          watched: draft.watched ?? ticket.watched,
          muted: draft.muted ?? ticket.muted,
        },
      },
      "Ticket saved",
    );
  };

  const moveTicket = (targetId: string, columnId: string): void => {
    void perform(
      {
        type: "ticket.move",
        requestId: createRequestId("ticket-move"),
        ticketId: targetId,
        columnId,
        position: "last",
      },
      "Ticket moved",
    );
  };

  const updateSettings = (patch: Partial<ProjectSettings>): void => {
    void perform({
      type: "settings.update",
      requestId: createRequestId("settings"),
      patch,
    });
  };

  const view = (() => {
    switch (activeView) {
      case "board":
        return (
          <BoardView
            onColumnCollapse={(column) =>
              void perform({
                type: "column.update",
                requestId: createRequestId("column-update"),
                columnId: column.id,
                patch: { collapsed: !column.collapsed },
              })
            }
            onCreate={createTicket}
            onCreateColumn={(title) =>
              void perform(
                {
                  type: "column.create",
                  requestId: createRequestId("column-create"),
                  title,
                },
                "Column added",
              )
            }
            onMove={moveTicket}
            onOpen={(ticket) => setTicketId(ticket.id)}
            onSelect={(id) =>
              setSelectedIds((current) => {
                const next = new Set(current);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              })
            }
            selectedIds={selectedIds}
            selectionMode={selectionMode}
            snapshot={snapshot}
            tickets={tickets}
          />
        );
      case "list":
        return (
          <ListView
            onCreate={createTicket}
            onOpen={(ticket) => setTicketId(ticket.id)}
            onSelect={(id) =>
              setSelectedIds((current) => {
                const next = new Set(current);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              })
            }
            selectedIds={selectedIds}
            selectionMode={selectionMode}
            snapshot={snapshot}
            tickets={tickets}
          />
        );
      case "calendar":
        return (
          <CalendarView
            onCreate={createTicket}
            onOpen={(ticket) => setTicketId(ticket.id)}
            snapshot={snapshot}
            tickets={tickets}
          />
        );
      case "notes":
        return (
          <NotesView
            activeTicketId={notesTicketId}
            onCreate={createTicket}
            onDelete={(id) =>
              void perform(
                {
                  type: "ticket.softDelete",
                  requestId: createRequestId("ticket-delete"),
                  ticketIds: [id],
                },
                "Ticket moved to trash",
              )
            }
            onSave={(ticket, patch) => void updateTicket(ticket, patch)}
            onSelect={setNotesTicketId}
            onToggleZen={() => setZen((value) => !value)}
            snapshot={snapshot}
            tickets={tickets}
            zen={zen}
          />
        );
      case "gantt":
        return (
          <GanttView
            onOpen={(ticket) => setTicketId(ticket.id)}
            onSchedule={(ticket, patch) => void updateTicket(ticket, patch)}
            snapshot={snapshot}
            tickets={tickets}
          />
        );
      case "team":
        return (
          <TeamView
            onExport={(format) =>
              void perform(
                {
                  type: "team.export",
                  requestId: createRequestId("team-export"),
                  format,
                },
                `Team chart exported as ${format.toUpperCase()}`,
              )
            }
            onHire={(member) =>
              void perform(
                {
                  type: "member.create",
                  requestId: createRequestId("member-create"),
                  member,
                },
                "Member hired",
              )
            }
            onReparent={(memberId, reportsTo) =>
              void perform(
                {
                  type: "member.reparent",
                  requestId: createRequestId("member-reparent"),
                  memberId,
                  reportsTo,
                },
                "Reporting line updated",
              )
            }
            snapshot={snapshot}
          />
        );
      case "graph":
        return (
          <GraphView
            onOpen={(ticket) => setTicketId(ticket.id)}
            snapshot={snapshot}
            tickets={tickets}
          />
        );
    }
  })();

  return (
    <div className={`open-kanban-app${zen ? " is-zen" : ""}`}>
      {!zen ? (
        <ShellHeader
          activeView={activeView}
          onCreateTicket={() => setCreatingTicket(true)}
          onNotifications={() => setNotificationsOpen((value) => !value)}
          onProjects={() => void controller.close()}
          onSearch={() => setSearchOpen(true)}
          onSessions={() => setSessionsOpen((value) => !value)}
          onSettings={() => setSettingsOpen(true)}
          onToggleSelection={() => {
            setSelectionMode((value) => !value);
            if (selectionMode) setSelectedIds(new Set());
          }}
          onToggleTheme={() =>
            updateSettings({
              theme: snapshot.settings.theme === "light" ? "dark" : "light",
            })
          }
          onView={setView}
          onWindow={(action) => void client.system.window({ action })}
          selectionMode={selectionMode}
          snapshot={snapshot}
        />
      ) : null}

      {snapshot.project.recovery ? (
        <section className="recovery-banner" role="status">
          <AlertTriangle aria-hidden="true" size={18} />
          <div>
            <strong>Recovery mode</strong>
            <span>
              Safely decoded data is read-only; source files have not been changed.
            </span>
          </div>
          <button
            disabled
            title="Repair-copy creation is performed by the privileged Project repair flow."
            type="button"
          >
            Create repaired copy
          </button>
        </section>
      ) : null}

      {snapshot.project.isQuickStart && !zen ? (
        <section className="quick-start-banner" role="status">
          <Info aria-hidden="true" size={17} />
          <span>
            <strong>This is a Quick start Project.</strong> Choose a permanent home
            when you are ready.
          </span>
          <button
            onClick={() =>
              void perform(
                {
                  type: "project.promoteQuickStart",
                  requestId: createRequestId("promote"),
                },
                "Quick start promoted",
              )
            }
            type="button"
          >
            Choose permanent home
          </button>
        </section>
      ) : null}

      {!zen ? (
        <FilterBar
          filters={filters}
          members={snapshot.members}
          onChange={setFilters}
          resultCount={tickets.length}
          totalCount={snapshot.tickets.length}
        />
      ) : null}

      {selectionMode && !zen ? (
        <BulkBar
          columns={snapshot.columns}
          count={selectedIds.size}
          onClear={() => setSelectedIds(new Set())}
          onDelete={() => {
            const ids = [...selectedIds];
            void perform(
              {
                type: "ticket.softDelete",
                requestId: createRequestId("bulk-delete"),
                ticketIds: ids,
              },
              `${ids.length} tickets moved to trash`,
            );
            setSelectedIds(new Set());
          }}
          onExit={() => {
            setSelectionMode(false);
            setSelectedIds(new Set());
          }}
          onExport={() => setExportOpen(true)}
          onMove={(columnId) => {
            const ids = [...selectedIds];
            void perform(
              {
                type: "ticket.bulkUpdate",
                requestId: createRequestId("bulk-move"),
                ticketIds: ids,
                patch: { columnId },
              },
              `${ids.length} tickets moved`,
            );
          }}
        />
      ) : null}

      <main className={`workspace-main workspace-main--${activeView}`}>{view}</main>

      {snapshot.conflicts.length && !zen ? (
        <button
          className="conflict-fab"
          onClick={() => setConflictsOpen(true)}
          type="button"
        >
          <AlertTriangle aria-hidden="true" size={16} />
          Review {snapshot.conflicts.length}{" "}
          {snapshot.conflicts.length === 1 ? "conflict" : "conflicts"}
        </button>
      ) : null}

      {sessionsOpen ? (
        <SessionsPanel
          client={client}
          onClose={() => setSessionsOpen(false)}
          snapshot={snapshot}
        />
      ) : null}
      {notificationsOpen ? (
        <NotificationPanel
          onClose={() => setNotificationsOpen(false)}
          onMarkRead={(notificationIds) =>
            void perform({
              type: "notification.markRead",
              requestId: createRequestId("notification-read"),
              notificationIds,
            })
          }
          snapshot={snapshot}
        />
      ) : null}

      {searchOpen ? (
        <SearchPalette
          onClose={() => setSearchOpen(false)}
          onOpenTicket={(ticket) => setTicketId(ticket.id)}
          onView={setView}
          snapshot={snapshot}
        />
      ) : null}
      {creatingTicket ? (
        <CreateTicketDialog
          columns={snapshot.columns}
          onClose={() => setCreatingTicket(false)}
          onCreate={createTicket}
        />
      ) : null}
      {selectedTicket ? (
        <TicketDetailsDialog
          onAttach={(id) =>
            void perform({
              type: "ticket.attachment.selectAndAttach",
              requestId: createRequestId("attachment-add"),
              ticketId: id,
            })
          }
          onAttachmentRemove={(id, attachmentId) =>
            void perform({
              type: "ticket.attachment.remove",
              requestId: createRequestId("attachment-remove"),
              ticketId: id,
              attachmentId,
            })
          }
          onClose={() => setTicketId(null)}
          onCommentAdd={(id, body) =>
            void perform({
              type: "ticket.comment.add",
              requestId: createRequestId("comment-add"),
              ticketId: id,
              body,
            })
          }
          onDelete={(id) =>
            void perform(
              {
                type: "ticket.softDelete",
                requestId: createRequestId("ticket-delete"),
                ticketIds: [id],
              },
              "Ticket moved to trash",
            )
          }
          onDuplicate={(id) =>
            void perform(
              {
                type: "ticket.duplicate",
                requestId: createRequestId("ticket-duplicate"),
                ticketId: id,
              },
              "Ticket duplicated",
            )
          }
          onLink={(
            id: string,
            targetId: string,
            relationship: TicketLink["type"],
          ) =>
            void perform({
              type: "ticket.link.add",
              requestId: createRequestId("link-add"),
              ticketId: id,
              targetId,
              relationship,
            })
          }
          onNavigate={(direction) => {
            const index = snapshot.tickets.findIndex(
              (item) => item.id === selectedTicket.id,
            );
            setTicketId(snapshot.tickets[index + direction]?.id ?? selectedTicket.id);
          }}
          onSave={updateTicket}
          onSubtaskAdd={(id, title) =>
            void perform({
              type: "ticket.subtask.add",
              requestId: createRequestId("subtask-add"),
              ticketId: id,
              title,
            })
          }
          onSubtaskToggle={(id, subtaskId) =>
            void perform({
              type: "ticket.subtask.toggle",
              requestId: createRequestId("subtask-toggle"),
              ticketId: id,
              subtaskId,
            })
          }
          snapshot={snapshot}
          ticket={selectedTicket}
        />
      ) : null}
      {settingsOpen ? (
        <SettingsDialog
          client={client}
          onClose={() => setSettingsOpen(false)}
          onIntent={(intent) => void perform(intent)}
          onOpenExport={() => setExportOpen(true)}
          onSettings={updateSettings}
          snapshot={snapshot}
        />
      ) : null}
      {conflictsOpen ? (
        <ConflictDialog
          conflicts={snapshot.conflicts}
          onClose={() => setConflictsOpen(false)}
          onResolve={(conflict, strategy, mergedBody) => {
            const intent: ProjectIntent =
              strategy === "merged" && mergedBody !== undefined
                ? {
                    type: "conflict.resolve",
                    requestId: createRequestId("conflict-resolve"),
                    conflictId: conflict.id,
                    strategy,
                    mergedBody,
                  }
                : {
                    type: "conflict.resolve",
                    requestId: createRequestId("conflict-resolve"),
                    conflictId: conflict.id,
                    strategy,
                  };
            void perform(intent, "Conflict resolved");
            setConflictsOpen(false);
          }}
        />
      ) : null}
      {exportOpen ? (
        <ExportDialog
          currentViewIds={tickets.map((item) => item.id)}
          onClose={() => setExportOpen(false)}
          onExport={async (options) => {
            const kind = {
              "markdown-bundle": "project-markdown",
              "obsidian-vault": "project-obsidian",
              json: "project-json",
              csv: "project-csv",
              "jira-csv": "project-jira",
            }[options.format];
            const destination = await client.system.selectExportDestination({
              suggestedName: `${snapshot.project.name.toLocaleLowerCase().replaceAll(/[^a-z0-9]+/gu, "-")}.${options.format === "json" ? "json" : options.format.includes("csv") ? "csv" : "zip"}`,
              kind,
            });
            if (destination.status === "cancelled") return false;
            return perform({
              type: "project.export",
              requestId: createRequestId("project-export"),
              ...options,
            });
          }}
          selectedIds={[...selectedIds]}
          totalCount={snapshot.tickets.length}
        />
      ) : null}

      <div aria-live="polite" className="toast-region">
        {toasts.map((item) => (
          <div className={`toast toast--${item.kind}`} key={item.id} role="status">
            {item.kind === "success" ? (
              <Check aria-hidden="true" size={16} />
            ) : item.kind === "warning" ? (
              <AlertTriangle aria-hidden="true" size={16} />
            ) : (
              <Info aria-hidden="true" size={16} />
            )}
            <span>{item.message}</span>
            {item.action ? (
              <button onClick={item.action.run} type="button">
                <Undo2 aria-hidden="true" size={14} />
                {item.action.label}
              </button>
            ) : null}
            <button
              aria-label="Dismiss notification"
              onClick={() =>
                setToasts((current) =>
                  current.filter((candidate) => candidate.id !== item.id),
                )
              }
              type="button"
            >
              <X aria-hidden="true" size={14} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
