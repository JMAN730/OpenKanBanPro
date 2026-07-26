import {
  Bell,
  BellOff,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Link2,
  MessageCircle,
  Paperclip,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Dialog } from "./Dialog";
import { MarkdownComposer } from "./MarkdownComposer";
import type {
  Column,
  Member,
  ProjectSnapshot,
  Ticket,
  TicketLink,
} from "../types";

interface CreateTicketDialogProps {
  columns: Column[];
  initialColumnId?: string;
  initialDate?: string;
  onClose: () => void;
  onCreate: (title: string, columnId: string, startDate?: string) => void;
}

export function CreateTicketDialog({
  columns,
  initialColumnId,
  initialDate,
  onClose,
  onCreate,
}: CreateTicketDialogProps) {
  const [title, setTitle] = useState("");
  const [columnId, setColumnId] = useState(
    initialColumnId ?? columns[0]?.id ?? "",
  );
  const [startDate, setStartDate] = useState(initialDate ?? "");
  const titleRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    titleRef.current?.focus();
  }, []);
  return (
    <Dialog
      className="create-ticket-dialog"
      description="Start with a clear title. Structure and Markdown can follow."
      onClose={onClose}
      title="Create ticket"
    >
      <form
        className="settings-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!title.trim() || !columnId) return;
          onCreate(title.trim(), columnId, startDate || undefined);
          onClose();
        }}
      >
        <label>
          Title
          <input
            aria-label="Title"
            maxLength={180}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="What outcome should be visible?"
            ref={titleRef}
            value={title}
          />
          <small>{title.length}/180</small>
        </label>
        <div className="form-grid">
          <label>
            Column
            <select
              onChange={(event) => setColumnId(event.target.value)}
              value={columnId}
            >
              {columns.map((column) => (
                <option key={column.id} value={column.id}>
                  {column.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            Start date
            <input
              onChange={(event) => setStartDate(event.target.value)}
              type="date"
              value={startDate}
            />
          </label>
        </div>
        <footer className="dialog-footer">
          <button onClick={onClose} type="button">
            Cancel
          </button>
          <button className="primary-button" disabled={!title.trim()} type="submit">
            Create ticket
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

interface TicketDetailsDialogProps {
  snapshot: ProjectSnapshot;
  ticket: Ticket;
  onClose: () => void;
  onNavigate: (direction: -1 | 1) => void;
  onSave: (ticket: Ticket, patch: Partial<Ticket>) => Promise<boolean>;
  onSubtaskAdd: (ticketId: string, title: string) => void;
  onSubtaskToggle: (ticketId: string, subtaskId: string) => void;
  onCommentAdd: (ticketId: string, body: string) => void;
  onAttach: (ticketId: string) => void;
  onAttachmentRemove: (ticketId: string, attachmentId: string) => void;
  onLink: (
    ticketId: string,
    targetId: string,
    relationship: TicketLink["type"],
  ) => void;
  onDuplicate: (ticketId: string) => void;
  onDelete: (ticketId: string) => void;
}

function memberName(members: Member[], id: string | null): string {
  return members.find((member) => member.id === id)?.name ?? "Unassigned";
}

export function TicketDetailsDialog({
  snapshot,
  ticket,
  onClose,
  onNavigate,
  onSave,
  onSubtaskAdd,
  onSubtaskToggle,
  onCommentAdd,
  onAttach,
  onAttachmentRemove,
  onLink,
  onDuplicate,
  onDelete,
}: TicketDetailsDialogProps) {
  const readOnly = Boolean(snapshot.project.recovery || ticket.lockedBy);
  const [draft, setDraft] = useState(() => structuredClone(ticket));
  const [saveState, setSaveState] = useState<"saved" | "unsaved" | "saving">(
    "saved",
  );
  const [subtaskTitle, setSubtaskTitle] = useState("");
  const [comment, setComment] = useState("");
  const [relatedTicketId, setRelatedTicketId] = useState("");
  const [relationship, setRelationship] =
    useState<TicketLink["type"]>("blocks");
  const [showCompleted, setShowCompleted] = useState(true);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [metadataOpen, setMetadataOpen] = useState(true);
  const conflicts = snapshot.conflicts.filter(
    (conflict) => conflict.ticketId === ticket.id,
  );
  const index = snapshot.tickets.findIndex((item) => item.id === ticket.id);

  useEffect(() => {
    setDraft(structuredClone(ticket));
    setSaveState("saved");
  }, [ticket.id]);

  const patch = <K extends keyof Ticket>(key: K, value: Ticket[K]): void => {
    setDraft((current) => ({ ...current, [key]: value }));
    setSaveState("unsaved");
  };

  const dueWarning =
    draft.startDate &&
    draft.dueDate &&
    draft.startDate.localeCompare(draft.dueDate) > 0;

  const activity = useMemo(
    () =>
      snapshot.activity.filter(
        (entry) => !entry.ticketId || entry.ticketId === ticket.id,
      ),
    [snapshot.activity, ticket.id],
  );

  return (
    <Dialog
      className="ticket-dialog"
      description={`${ticket.id} · ${memberName(snapshot.members, ticket.assigneeId)}`}
      onClose={onClose}
      title="Ticket details"
    >
      <div className="ticket-dialog-pager">
        <button
          aria-label="Previous ticket"
          disabled={index <= 0}
          onClick={() => onNavigate(-1)}
          type="button"
        >
          <ChevronLeft aria-hidden="true" size={15} />
        </button>
        <span>
          {index + 1} of {snapshot.tickets.length}
        </span>
        <button
          aria-label="Next ticket"
          disabled={index >= snapshot.tickets.length - 1}
          onClick={() => onNavigate(1)}
          type="button"
        >
          <ChevronRight aria-hidden="true" size={15} />
        </button>
      </div>

      {readOnly ? (
        <div className="inline-warning" role="status">
          <strong>
            {snapshot.project.recovery
              ? "Recovery mode is read-only"
              : `Being edited by ${ticket.lockedBy}`}
          </strong>
          <span>
            Inspect everything safely. Save and destructive actions are disabled.
          </span>
        </div>
      ) : null}
      {conflicts.length ? (
        <div className="inline-warning" role="status">
          <strong>Conflict requires attention</strong>
          <span>Resolve the stored divergence before relying on this revision.</span>
        </div>
      ) : null}

      <div className={`ticket-dialog-layout${metadataOpen ? "" : " metadata-closed"}`}>
        <main className="ticket-dialog-main">
          <label className="ticket-title-input">
            <span className="sr-only">Title</span>
            <input
              aria-label="Title"
              maxLength={180}
              onChange={(event) => patch("title", event.target.value)}
              readOnly={readOnly}
              value={draft.title}
            />
          </label>

          <MarkdownComposer
            onChange={(value) => patch("body", value)}
            readOnly={readOnly}
            value={draft.body}
          />

          <section className="ticket-section">
            <header>
              <div>
                <p className="eyebrow">Checklist</p>
                <h3>Subtasks</h3>
              </div>
              <span>
                {ticket.subtasks.filter((subtask) => subtask.done).length}/
                {ticket.subtasks.length}
              </span>
              <button
                onClick={() => setShowCompleted((value) => !value)}
                type="button"
              >
                {showCompleted ? (
                  <EyeOff aria-hidden="true" size={14} />
                ) : (
                  <Eye aria-hidden="true" size={14} />
                )}
                {showCompleted ? "Hide completed" : "Show completed"}
              </button>
            </header>
            <ul className="subtask-list">
              {ticket.subtasks
                .filter((subtask) => showCompleted || !subtask.done)
                .map((subtask, subtaskIndex) => (
                  <li key={subtask.id}>
                    <label>
                      <input
                        checked={subtask.done}
                        disabled={readOnly}
                        onChange={() => onSubtaskToggle(ticket.id, subtask.id)}
                        type="checkbox"
                      />
                      <span>{subtask.title}</span>
                    </label>
                    <small>
                      {subtask.assigneeId
                        ? memberName(snapshot.members, subtask.assigneeId)
                        : "Unassigned"}
                      {subtask.dueDate ? ` · ${subtask.dueDate}` : ""}
                    </small>
                    <div className="subtask-order">
                      <button
                        aria-label={`Move ${subtask.title} up`}
                        disabled={subtaskIndex === 0}
                        title={
                          subtaskIndex === 0
                            ? "Already first"
                            : "Subtask reordering will be applied on save"
                        }
                        type="button"
                      >
                        ↑
                      </button>
                      <button
                        aria-label={`Move ${subtask.title} down`}
                        disabled={subtaskIndex === ticket.subtasks.length - 1}
                        title={
                          subtaskIndex === ticket.subtasks.length - 1
                            ? "Already last"
                            : "Subtask reordering will be applied on save"
                        }
                        type="button"
                      >
                        ↓
                      </button>
                    </div>
                  </li>
                ))}
            </ul>
            <form
              className="inline-add-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (!subtaskTitle.trim()) return;
                onSubtaskAdd(ticket.id, subtaskTitle.trim());
                setSubtaskTitle("");
              }}
            >
              <label className="sr-only" htmlFor="new-subtask">
                New subtask
              </label>
              <input
                id="new-subtask"
                onChange={(event) => setSubtaskTitle(event.target.value)}
                placeholder="Add a subtask"
                value={subtaskTitle}
              />
              <button disabled={!subtaskTitle.trim() || readOnly} type="submit">
                <Plus aria-hidden="true" size={14} />
                Add subtask
              </button>
            </form>
          </section>

          <section className="ticket-section">
            <header>
              <div>
                <p className="eyebrow">Project files</p>
                <h3>Attachments</h3>
              </div>
              <button disabled={readOnly} onClick={() => onAttach(ticket.id)} type="button">
                <Paperclip aria-hidden="true" size={14} />
                Attach file
              </button>
            </header>
            <ul className="attachment-list">
              {ticket.attachments.map((attachment) => (
                <li key={attachment.id}>
                  <Paperclip aria-hidden="true" size={15} />
                  <span>
                    <strong>{attachment.name}</strong>
                    <small>
                      {attachment.mediaType} ·{" "}
                      {Math.max(1, Math.round(attachment.size / 1024))} KB
                    </small>
                  </span>
                  <button
                    disabled={readOnly}
                    onClick={() => onAttachmentRemove(ticket.id, attachment.id)}
                    title="Remove this attachment"
                    type="button"
                  >
                    Remove
                  </button>
                </li>
              ))}
              {!ticket.attachments.length ? (
                <li className="empty-copy">No attachments yet.</li>
              ) : null}
            </ul>
          </section>

          <section className="ticket-section">
            <header>
              <div>
                <p className="eyebrow">Connected work</p>
                <h3>Relationships</h3>
              </div>
            </header>
            <ul className="relationship-list">
              {ticket.links.map((link) => (
                <li key={`${link.targetId}-${link.type}`}>
                  <Link2 aria-hidden="true" size={14} />
                  <strong>
                    {link.type} ·{" "}
                    {snapshot.tickets.find((item) => item.id === link.targetId)
                      ?.title ?? "Deleted ticket"}
                  </strong>
                </li>
              ))}
            </ul>
            <div className="relationship-add">
              <label>
                Relationship
                <select
                  onChange={(event) =>
                    setRelationship(event.target.value as TicketLink["type"])
                  }
                  value={relationship}
                >
                  <option value="blocks">Blocks</option>
                  <option value="relates_to">Relates to</option>
                  <option value="duplicates">Duplicates</option>
                  <option value="parent">Parent</option>
                </select>
              </label>
              <label>
                Related ticket
                <select
                  aria-label="Related ticket"
                  onChange={(event) => setRelatedTicketId(event.target.value)}
                  value={relatedTicketId}
                >
                  <option value="">Choose a Ticket</option>
                  {snapshot.tickets
                    .filter((item) => item.id !== ticket.id)
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title}
                      </option>
                    ))}
                </select>
              </label>
              <button
                disabled={!relatedTicketId || readOnly}
                onClick={() => {
                  if (relatedTicketId)
                    onLink(ticket.id, relatedTicketId, relationship);
                  setRelatedTicketId("");
                }}
                type="button"
              >
                Add relationship
              </button>
            </div>
          </section>

          <section className="ticket-section">
            <header>
              <div>
                <p className="eyebrow">Discussion</p>
                <h3>Comments</h3>
              </div>
              <span>{ticket.comments.length}</span>
            </header>
            <ol className="comment-list">
              {ticket.comments.map((item) => (
                <li key={item.id}>
                  <span className="member-avatar">
                    {snapshot.members.find((member) => member.id === item.authorId)
                      ?.initials ?? "?"}
                  </span>
                  <div>
                    <strong>{memberName(snapshot.members, item.authorId)}</strong>
                    <time>{item.createdAt.slice(0, 10)}</time>
                    <p>{item.body}</p>
                  </div>
                </li>
              ))}
            </ol>
            <form
              className="comment-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (!comment.trim()) return;
                onCommentAdd(ticket.id, comment.trim());
                setComment("");
              }}
            >
              <label htmlFor="new-comment">New comment</label>
              <textarea
                id="new-comment"
                onChange={(event) => setComment(event.target.value)}
                placeholder="Add context, a decision, or a question…"
                value={comment}
              />
              <button
                className="primary-button"
                disabled={!comment.trim() || readOnly}
                type="submit"
              >
                <MessageCircle aria-hidden="true" size={14} />
                Add comment
              </button>
            </form>
          </section>

          <section className="ticket-section activity-section">
            <header>
              <div>
                <p className="eyebrow">Append-only</p>
                <h3>Activity</h3>
              </div>
            </header>
            <ol>
              {activity.map((entry) => (
                <li key={entry.id}>
                  <span />
                  <div>
                    <strong>{entry.summary}</strong>
                    <time>{entry.createdAt.replace("T", " ").slice(0, 16)}</time>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </main>

        {metadataOpen ? (
          <aside className="ticket-metadata">
            <header>
              <strong>Properties</strong>
              <button
                aria-label="Collapse metadata"
                onClick={() => setMetadataOpen(false)}
                type="button"
              >
                <ChevronRight aria-hidden="true" size={15} />
              </button>
            </header>
            <label>
              Status
              <select
                disabled={readOnly}
                onChange={(event) => patch("columnId", event.target.value)}
                value={draft.columnId}
              >
                {snapshot.columns.map((column) => (
                  <option key={column.id} value={column.id}>
                    {column.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Priority
              <select
                disabled={readOnly}
                onChange={(event) =>
                  patch("priority", event.target.value as Ticket["priority"])
                }
                value={draft.priority}
              >
                {(["critical", "high", "medium", "low", "none"] as const).map(
                  (priority) => (
                    <option key={priority} value={priority}>
                      {priority}
                    </option>
                  ),
                )}
              </select>
            </label>
            <label>
              Type
              <select
                disabled={readOnly}
                onChange={(event) =>
                  patch("type", event.target.value as Ticket["type"])
                }
                value={draft.type}
              >
                {(["task", "bug", "feature", "story", "spike"] as const).map(
                  (type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ),
                )}
              </select>
            </label>
            <label>
              Assignee
              <select
                disabled={readOnly}
                onChange={(event) =>
                  patch("assigneeId", event.target.value || null)
                }
                value={draft.assigneeId ?? ""}
              >
                <option value="">Unassigned</option>
                {snapshot.members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Tags
              <input
                disabled={readOnly}
                onChange={(event) =>
                  patch(
                    "tags",
                    event.target.value
                      .split(",")
                      .map((tag) => tag.trim())
                      .filter(Boolean),
                  )
                }
                value={draft.tags.join(", ")}
              />
            </label>
            <div className="form-grid">
              <label>
                Start
                <input
                  disabled={readOnly}
                  onChange={(event) =>
                    patch("startDate", event.target.value || null)
                  }
                  type="date"
                  value={draft.startDate ?? ""}
                />
              </label>
              <label>
                Due
                <input
                  disabled={readOnly}
                  onChange={(event) =>
                    patch("dueDate", event.target.value || null)
                  }
                  type="date"
                  value={draft.dueDate ?? ""}
                />
              </label>
            </div>
            {dueWarning ? (
              <p className="field-warning" role="alert">
                Start date is after the due date.
              </p>
            ) : null}
            <label>
              Sprint
              <select
                disabled={readOnly}
                onChange={(event) =>
                  patch("sprintId", event.target.value || null)
                }
                value={draft.sprintId ?? ""}
              >
                <option value="">No sprint</option>
                {snapshot.sprints.map((sprint) => (
                  <option key={sprint.id} value={sprint.id}>
                    {sprint.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Epic
              <select
                disabled={readOnly}
                onChange={(event) =>
                  patch("epicId", event.target.value || null)
                }
                value={draft.epicId ?? ""}
              >
                <option value="">No epic</option>
                {snapshot.epics.map((epic) => (
                  <option key={epic.id} value={epic.id}>
                    {epic.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Icon
              <select
                disabled={readOnly}
                onChange={(event) => patch("icon", event.target.value)}
                value={draft.icon}
              >
                <option value="circle">Circle</option>
                <option value="rocket">Rocket</option>
                <option value="shield">Shield</option>
                <option value="sparkles">Sparkles</option>
                <option value="archive">Archive</option>
                <option value="command">Command</option>
              </select>
              <small>Bundled catalog only · no suggestion network</small>
            </label>
            {snapshot.fields.map((field) => (
              <label key={field.id}>
                {field.name}
                <input
                  disabled={readOnly}
                  readOnly
                  title="Custom field editing is available from the Fields settings section."
                  value={String(ticket.customFields[field.yamlKey] ?? "")}
                />
              </label>
            ))}
            <div className="metadata-toggle-row">
              <button
                aria-pressed={draft.watched}
                disabled={readOnly}
                onClick={() => patch("watched", !draft.watched)}
                type="button"
              >
                {draft.watched ? (
                  <BellOff aria-hidden="true" size={14} />
                ) : (
                  <Bell aria-hidden="true" size={14} />
                )}
                {draft.watched ? "Unwatch" : "Watch"}
              </button>
              <button
                aria-pressed={draft.muted}
                disabled={readOnly}
                onClick={() => patch("muted", !draft.muted)}
                type="button"
              >
                {draft.muted ? "Unmute" : "Mute"}
              </button>
            </div>
          </aside>
        ) : (
          <button
            aria-label="Expand metadata"
            className="metadata-expand"
            onClick={() => setMetadataOpen(true)}
            type="button"
          >
            <ChevronLeft aria-hidden="true" size={15} />
          </button>
        )}
      </div>

      <footer className="ticket-dialog-footer">
        <div>
          <button disabled={readOnly} onClick={() => onDuplicate(ticket.id)} type="button">
            <Copy aria-hidden="true" size={14} />
            Duplicate
          </button>
          {!deleteConfirm ? (
            <button
              className="danger-text"
              disabled={readOnly}
              onClick={() => setDeleteConfirm(true)}
              type="button"
            >
              <Trash2 aria-hidden="true" size={14} />
              Move to trash
            </button>
          ) : (
            <>
              <span>Move to 30-day trash?</span>
              <button
                className="danger-button"
                onClick={() => {
                  onDelete(ticket.id);
                  onClose();
                }}
                type="button"
              >
                Confirm delete
              </button>
              <button onClick={() => setDeleteConfirm(false)} type="button">
                Cancel
              </button>
            </>
          )}
        </div>
        <div className="save-cluster">
          <span aria-live="polite">
            {saveState === "saved"
              ? "All changes saved"
              : saveState === "saving"
                ? "Saving…"
                : "Unsaved changes"}
          </span>
          <button
            className="primary-button"
            disabled={saveState === "saved" || readOnly || Boolean(dueWarning)}
            onClick={() => {
              setSaveState("saving");
              void onSave(ticket, draft).then((ok) =>
                setSaveState(ok ? "saved" : "unsaved"),
              );
            }}
            type="button"
          >
            <Save aria-hidden="true" size={15} />
            Save changes
          </button>
        </div>
      </footer>
    </Dialog>
  );
}
