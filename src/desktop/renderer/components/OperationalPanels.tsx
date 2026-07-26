import {
  AlertTriangle,
  Bell,
  Check,
  ChevronDown,
  CircleStop,
  Download,
  Maximize2,
  PanelBottomClose,
  Pause,
  Play,
  RefreshCw,
  TerminalSquare,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";

import { Dialog } from "./Dialog";
import type {
  Conflict,
  ProjectSnapshot,
  RendererClient,
  SessionHandle,
  SessionNotice,
} from "../types";

interface SessionsPanelProps {
  client: RendererClient;
  snapshot: ProjectSnapshot;
  onClose: () => void;
}

export function SessionsPanel({
  client,
  snapshot,
  onClose,
}: SessionsPanelProps) {
  const [runtimeId, setRuntimeId] = useState(
    snapshot.runtimes.find((runtime) => runtime.status === "found")?.id ?? "",
  );
  const [memberId, setMemberId] = useState("");
  const [plainShell, setPlainShell] = useState(false);
  const [handle, setHandle] = useState<SessionHandle | null>(null);
  const [notices, setNotices] = useState<SessionNotice[]>([]);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const activeSession =
    (handle
      ? snapshot.sessions.find((session) => session.id === handle.token)
      : undefined) ??
    snapshot.sessions.find((session) => session.state === "running") ??
    snapshot.sessions[0];

  useEffect(() => {
    if (!handle) return;
    return client.session.attach({ handle }, (notice) => {
      setNotices((current) => [...current.slice(-499), notice]);
    });
  }, [client, handle]);

  const launch = async (): Promise<void> => {
    setLaunchError(null);
    const result = await client.session.launch({
      projectCapability: snapshot.capability,
      intent: {
        runtimeId,
        memberId: memberId || null,
        ticketId: null,
        plainShellConfirmed: plainShell,
      },
    });
    if (result.status === "rejected") setLaunchError(result.error.message);
    else {
      setHandle(result.handle);
      setNotices([
        { sequence: 0, state: "running", text: "Session ready" },
      ]);
    }
  };

  const control = async (
    action: "suspend" | "resume" | "stop" | "restart" | "pin" | "unpin",
  ): Promise<void> => {
    const target = handle ?? (activeSession ? { token: activeSession.id } : null);
    if (!target) return;
    await client.session.control({ handle: target, action });
  };

  return (
    <aside
      aria-label="Sessions"
      className={`sessions-panel${collapsed ? " is-collapsed" : ""}`}
    >
      <header>
        <div>
          <TerminalSquare aria-hidden="true" size={17} />
          <div>
            <strong>Sessions</strong>
            <small>Explicit local runtimes</small>
          </div>
        </div>
        <button
          aria-label={collapsed ? "Expand Sessions" : "Collapse Sessions"}
          onClick={() => setCollapsed((value) => !value)}
          type="button"
        >
          <ChevronDown aria-hidden="true" size={16} />
        </button>
        <button aria-label="Close Sessions" onClick={onClose} type="button">
          <X aria-hidden="true" size={16} />
        </button>
      </header>
      {!collapsed ? (
        <>
          <div className="session-launcher">
            <label>
              Runtime
              <select
                onChange={(event) => setRuntimeId(event.target.value)}
                value={runtimeId}
              >
                {snapshot.runtimes.map((runtime) => (
                  <option
                    disabled={runtime.status !== "found"}
                    key={runtime.id}
                    value={runtime.id}
                  >
                    {runtime.name} · {runtime.status}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Member
              <select
                onChange={(event) => setMemberId(event.target.value)}
                value={memberId}
              >
                <option value="">Unbound session</option>
                {snapshot.members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="plain-shell-confirm">
              <input
                checked={plainShell}
                onChange={(event) => setPlainShell(event.target.checked)}
                type="checkbox"
              />
              I approve an unbound plain shell
            </label>
            <button
              className="primary-button"
              disabled={!runtimeId}
              onClick={() => void launch()}
              type="button"
            >
              <Play aria-hidden="true" size={14} />
              Start session
            </button>
            {launchError ? <p role="alert">{launchError}</p> : null}
          </div>

          <div className="session-tabs" role="tablist" aria-label="Open sessions">
            {snapshot.sessions.map((session) => (
              <button
                aria-selected={activeSession?.id === session.id}
                key={session.id}
                role="tab"
                type="button"
              >
                <span className={`status-dot status-dot--${session.state}`} />
                {session.title}
              </button>
            ))}
          </div>

          <div className="terminal-surface" aria-label="Terminal transcript" role="log">
            <div className="terminal-line terminal-line--system">
              Open Kanban · transcript is sensitive and machine-local
            </div>
            {(notices.length
              ? notices.map((notice) => notice.text)
              : activeSession?.transcript ?? ["No output yet."]
            ).map((line, index) => (
              <div className="terminal-line" key={`${index}-${line}`}>
                <span>$</span> {line}
              </div>
            ))}
          </div>

          <footer>
            <span>
              <span
                className={`status-dot status-dot--${activeSession?.state ?? "idle"}`}
              />
              {activeSession?.state ?? "idle"}
            </span>
            <div>
              <button
                aria-label="Suspend session"
                disabled={!activeSession && !handle}
                onClick={() => void control("suspend")}
                type="button"
              >
                <Pause aria-hidden="true" size={14} />
              </button>
              <button
                aria-label="Resume session"
                disabled={!activeSession && !handle}
                onClick={() => void control("resume")}
                type="button"
              >
                <Play aria-hidden="true" size={14} />
              </button>
              <button
                aria-label="Restart session"
                disabled={!activeSession && !handle}
                onClick={() => void control("restart")}
                type="button"
              >
                <RefreshCw aria-hidden="true" size={14} />
              </button>
              <button
                aria-label="Stop session"
                disabled={!activeSession && !handle}
                onClick={() => void control("stop")}
                type="button"
              >
                <CircleStop aria-hidden="true" size={14} />
              </button>
              <button
                aria-label="Pop out session"
                disabled
                title="Pop-out is available in the packaged desktop window."
                type="button"
              >
                <Maximize2 aria-hidden="true" size={14} />
              </button>
              <button
                aria-label="Close Sessions panel"
                onClick={onClose}
                type="button"
              >
                <PanelBottomClose aria-hidden="true" size={14} />
              </button>
            </div>
          </footer>
        </>
      ) : null}
    </aside>
  );
}

interface ConflictDialogProps {
  conflicts: Conflict[];
  onClose: () => void;
  onResolve: (
    conflict: Conflict,
    strategy: "local" | "remote" | "merged",
    mergedBody?: string,
  ) => void;
}

export function ConflictDialog({
  conflicts,
  onClose,
  onResolve,
}: ConflictDialogProps) {
  const [index] = useState(0);
  const conflict = conflicts[index];
  const [mergedBody, setMergedBody] = useState(conflict?.localBody ?? "");

  useEffect(() => {
    setMergedBody(conflict?.localBody ?? "");
  }, [conflict?.id, conflict?.localBody]);

  return (
    <Dialog
      className="conflict-dialog"
      description="Both revisions remain available until you explicitly choose."
      onClose={onClose}
      title="Resolve conflicts"
    >
      {conflict ? (
        <>
          <div className="conflict-nav">
            <AlertTriangle aria-hidden="true" size={18} />
            <strong>
              Conflict {index + 1} of {conflicts.length}
            </strong>
            <span>{conflict.ticketId}</span>
          </div>
          <div className="conflict-versions">
            <section aria-label="Local version">
              <header>
                <strong>Local version</strong>
                <button
                  onClick={() => onResolve(conflict, "local")}
                  type="button"
                >
                  Keep local
                </button>
              </header>
              <pre>{conflict.localBody}</pre>
            </section>
            <section aria-label="Remote version">
              <header>
                <strong>Remote version</strong>
                <button
                  onClick={() => onResolve(conflict, "remote")}
                  type="button"
                >
                  Keep remote
                </button>
              </header>
              <pre>{conflict.remoteBody}</pre>
            </section>
          </div>
          <label className="merged-version">
            Merged version
            <textarea
              onChange={(event) => setMergedBody(event.target.value)}
              value={mergedBody}
            />
          </label>
          <footer className="dialog-footer">
            <span>The selected revision is still validated against the current Lease.</span>
            <button
              className="primary-button"
              onClick={() => onResolve(conflict, "merged", mergedBody)}
              type="button"
            >
              <Check aria-hidden="true" size={15} />
              Keep merged version
            </button>
          </footer>
        </>
      ) : (
        <div className="empty-state">
          <Check aria-hidden="true" size={30} />
          <strong>No unresolved conflicts</strong>
          <p>Concurrent edits are currently aligned.</p>
        </div>
      )}
    </Dialog>
  );
}

interface NotificationPanelProps {
  snapshot: ProjectSnapshot;
  onClose: () => void;
  onMarkRead: (ids: string[]) => void;
}

export function NotificationPanel({
  snapshot,
  onClose,
  onMarkRead,
}: NotificationPanelProps) {
  const [kind, setKind] = useState<"all" | "alert" | "activity">("all");
  const visible = snapshot.notifications.filter(
    (item) => kind === "all" || item.kind === kind,
  );
  return (
    <aside aria-label="Notifications" className="notification-panel">
      <header>
        <div>
          <Bell aria-hidden="true" size={17} />
          <strong>Notifications</strong>
        </div>
        <button
          disabled={!snapshot.notifications.some((item) => !item.read)}
          onClick={() =>
            onMarkRead(snapshot.notifications.map((item) => item.id))
          }
          type="button"
        >
          Mark all read
        </button>
        <button aria-label="Close Notifications" onClick={onClose} type="button">
          <X aria-hidden="true" size={16} />
        </button>
      </header>
      <div className="segmented-control" aria-label="Notification type">
        {(["all", "alert", "activity"] as const).map((item) => (
          <button
            aria-pressed={kind === item}
            key={item}
            onClick={() => setKind(item)}
            type="button"
          >
            {item}
          </button>
        ))}
      </div>
      <ol>
        {visible.map((notification) => (
          <li className={notification.read ? "is-read" : ""} key={notification.id}>
            <span className={`notification-kind notification-kind--${notification.kind}`} />
            <div>
              <strong>{notification.title}</strong>
              <p>{notification.detail}</p>
              <time>{notification.createdAt.replace("T", " ").slice(0, 16)}</time>
            </div>
            {!notification.read ? (
              <button
                aria-label={`Mark ${notification.title} read`}
                onClick={() => onMarkRead([notification.id])}
                type="button"
              >
                <Check aria-hidden="true" size={13} />
              </button>
            ) : null}
          </li>
        ))}
      </ol>
      {!visible.length ? (
        <div className="empty-state compact-empty">
          <Bell aria-hidden="true" size={25} />
          <strong>Nothing here</strong>
          <p>New local activity and alerts will appear here.</p>
        </div>
      ) : null}
    </aside>
  );
}

interface ExportDialogProps {
  selectedIds: string[];
  currentViewIds: string[];
  totalCount: number;
  onClose: () => void;
  onExport: (options: {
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
  }) => Promise<boolean>;
}

export function ExportDialog({
  selectedIds,
  currentViewIds,
  totalCount,
  onClose,
  onExport,
}: ExportDialogProps) {
  const [format, setFormat] = useState<
    "markdown-bundle" | "obsidian-vault" | "json" | "csv" | "jira-csv"
  >("markdown-bundle");
  const [scope, setScope] = useState<"all" | "current-view" | "selected">(
    selectedIds.length ? "selected" : "all",
  );
  const [includeAttachments, setIncludeAttachments] = useState(true);
  const [includeComments, setIncludeComments] = useState(true);
  const [includeActivity, setIncludeActivity] = useState(false);
  const [phase, setPhase] = useState<
    "idle" | "gather" | "pack" | "save" | "complete" | "error"
  >("idle");
  const count =
    scope === "selected"
      ? selectedIds.length
      : scope === "current-view"
        ? currentViewIds.length
        : totalCount;

  const run = async (): Promise<void> => {
    setPhase("gather");
    await Promise.resolve();
    setPhase("pack");
    const ticketIds =
      scope === "selected"
        ? selectedIds
        : scope === "current-view"
          ? currentViewIds
          : [];
    setPhase("save");
    const ok = await onExport({
      format,
      scope,
      ticketIds,
      includeAttachments,
      includeComments,
      includeActivity,
    });
    setPhase(ok ? "complete" : "error");
  };

  return (
    <Dialog
      className="export-dialog"
      description="Generate a portable artifact from one immutable Project revision."
      onClose={onClose}
      title="Export project"
    >
      <div className="export-layout">
        <section>
          <h3>Format</h3>
          <div className="export-format-grid">
            {(
              [
                ["markdown-bundle", "Markdown bundle", "Portable archive"],
                ["obsidian-vault", "Obsidian vault", "Linked local notes"],
                ["json", "JSON snapshot", "One structured document"],
                ["csv", "Flat CSV", "Spreadsheet analysis"],
                ["jira-csv", "Jira CSV", "Import-ready columns"],
              ] as const
            ).map(([id, label, hint]) => (
              <label className="choice-card" key={id}>
                <input
                  checked={format === id}
                  name="export-format"
                  onChange={() => setFormat(id)}
                  type="radio"
                />
                <Download aria-hidden="true" size={18} />
                <span>
                  <strong>{label}</strong>
                  <small>{hint}</small>
                </span>
              </label>
            ))}
          </div>
        </section>
        <section className="export-options">
          <h3>Scope</h3>
          <label>
            <input
              checked={scope === "all"}
              name="export-scope"
              onChange={() => setScope("all")}
              type="radio"
            />
            All tickets ({totalCount})
          </label>
          <label>
            <input
              checked={scope === "current-view"}
              name="export-scope"
              onChange={() => setScope("current-view")}
              type="radio"
            />
            Current view ({currentViewIds.length})
          </label>
          <label>
            <input
              checked={scope === "selected"}
              disabled={!selectedIds.length}
              name="export-scope"
              onChange={() => setScope("selected")}
              type="radio"
            />
            Selected ({selectedIds.length})
          </label>
          <h3>Include</h3>
          <label>
            <input
              checked={includeAttachments}
              onChange={(event) => setIncludeAttachments(event.target.checked)}
              type="checkbox"
            />
            Attachments
          </label>
          <label>
            <input
              checked={includeComments}
              onChange={(event) => setIncludeComments(event.target.checked)}
              type="checkbox"
            />
            Comments
          </label>
          <label>
            <input
              checked={includeActivity}
              onChange={(event) => setIncludeActivity(event.target.checked)}
              type="checkbox"
            />
            Activity entries
          </label>
          <div className="export-estimate">
            <span>Estimated bundle</span>
            <strong>{Math.max(1, count * 2)}–{Math.max(2, count * 5)} MB</strong>
          </div>
        </section>
      </div>
      {phase !== "idle" ? (
        <div className={`export-progress export-progress--${phase}`} role="status">
          {phase === "complete" ? (
            <>
              <Check aria-hidden="true" size={18} />
              Export saved
            </>
          ) : phase === "error" ? (
            <>
              <AlertTriangle aria-hidden="true" size={18} />
              Export was not saved
            </>
          ) : (
            <>
              <span className="activity-spinner" />
              {phase === "gather"
                ? "Gathering revision-pinned data…"
                : phase === "pack"
                  ? "Building safe entries…"
                  : "Waiting for destination…"}
            </>
          )}
        </div>
      ) : null}
      <footer className="dialog-footer">
        <span>
          Archive paths and attachment sources are validated before publication.
        </span>
        <button onClick={onClose} type="button">
          {phase === "complete" ? "Close" : "Cancel"}
        </button>
        <button
          className="primary-button"
          disabled={!count || !["idle", "error"].includes(phase)}
          onClick={() => void run()}
          type="button"
        >
          Export {count} tickets
        </button>
      </footer>
    </Dialog>
  );
}
