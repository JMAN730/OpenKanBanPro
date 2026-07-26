import {
  ArrowDownAZ,
  CalendarClock,
  FilePlus2,
  Focus,
  PanelLeftClose,
  Save,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { MarkdownComposer } from "../components/MarkdownComposer";
import type { ProjectSnapshot, Ticket } from "../types";

type NotesSort = "title" | "created" | "priority" | "due";

interface NotesViewProps {
  snapshot: ProjectSnapshot;
  tickets: Ticket[];
  activeTicketId: string | null;
  zen: boolean;
  onSelect: (ticketId: string) => void;
  onToggleZen: () => void;
  onSave: (ticket: Ticket, patch: Pick<Ticket, "title" | "body">) => void;
  onCreate: (title: string, columnId: string) => void;
  onDelete: (ticketId: string) => void;
}

const priorityOrder: Record<Ticket["priority"], number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  none: 4,
};

export function NotesView({
  snapshot,
  tickets,
  activeTicketId,
  zen,
  onSelect,
  onToggleZen,
  onSave,
  onCreate,
  onDelete,
}: NotesViewProps) {
  const active =
    tickets.find((ticket) => ticket.id === activeTicketId) ?? tickets[0] ?? null;
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<NotesSort>("created");
  const [title, setTitle] = useState(active?.title ?? "");
  const [body, setBody] = useState(active?.body ?? "");
  const [saveState, setSaveState] = useState<"saved" | "unsaved" | "saving">(
    "saved",
  );
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setTitle(active?.title ?? "");
    setBody(active?.body ?? "");
    setSaveState("saved");
    setConfirmDelete(false);
  }, [active?.body, active?.id, active?.title]);

  const visible = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    const filtered = normalized
      ? tickets.filter((ticket) =>
          `${ticket.title}\n${ticket.body}`
            .toLocaleLowerCase()
            .includes(normalized),
        )
      : tickets;
    return [...filtered].sort((left, right) => {
      if (sort === "title") return left.title.localeCompare(right.title);
      if (sort === "priority")
        return priorityOrder[left.priority] - priorityOrder[right.priority];
      if (sort === "due")
        return (left.dueDate ?? "9999").localeCompare(
          right.dueDate ?? "9999",
        );
      return right.createdAt.localeCompare(left.createdAt);
    });
  }, [query, sort, tickets]);

  const save = (): void => {
    if (!active || snapshot.project.recovery) return;
    setSaveState("saving");
    onSave(active, { title: title.trim() || active.title, body });
    queueMicrotask(() => setSaveState("saved"));
  };

  return (
    <section className={`notes-view${zen ? " notes-view--zen" : ""}`}>
      {!zen ? (
        <aside className="notes-sidebar">
          <div className="notes-sidebar-header">
            <div>
              <p className="eyebrow">Ticket projection</p>
              <h2>Notes</h2>
            </div>
            <button
              aria-label="Create note"
              onClick={() => setCreating(true)}
              type="button"
            >
              <FilePlus2 aria-hidden="true" size={17} />
            </button>
          </div>
          <div className="notes-search">
            <Search aria-hidden="true" size={14} />
            <label className="sr-only" htmlFor="notes-search">
              Search notes
            </label>
            <input
              id="notes-search"
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search title and body"
              value={query}
            />
          </div>
          <label className="notes-sort">
            <ArrowDownAZ aria-hidden="true" size={14} />
            <span className="sr-only">Sort notes</span>
            <select
              onChange={(event) => setSort(event.target.value as NotesSort)}
              value={sort}
            >
              <option value="created">Recently created</option>
              <option value="title">Title</option>
              <option value="priority">Priority</option>
              <option value="due">Due date</option>
            </select>
          </label>
          <div className="note-list">
            {visible.map((ticket) => (
              <button
                aria-current={ticket.id === active?.id ? "page" : undefined}
                aria-label={`Open note ${ticket.title}`}
                key={ticket.id}
                onClick={() => onSelect(ticket.id)}
                type="button"
              >
                <span className={`priority-dot priority-dot--${ticket.priority}`} />
                <span>
                  <strong>{ticket.title}</strong>
                  <small>
                    {ticket.body.replaceAll(/[#>*_[\]`]/gu, "").slice(0, 72) ||
                      "Empty note"}
                  </small>
                  <span className="note-meta">
                    {snapshot.columns.find(
                      (column) => column.id === ticket.columnId,
                    )?.title ?? "Uncategorised"}
                    {ticket.tags[0] ? ` · #${ticket.tags[0]}` : ""}
                  </span>
                </span>
              </button>
            ))}
            {!visible.length ? (
              <div className="empty-state compact-empty">
                <Search aria-hidden="true" size={22} />
                <strong>No matching notes</strong>
                <p>Notes search only title and body, locally.</p>
              </div>
            ) : null}
          </div>
        </aside>
      ) : null}

      <article className="note-editor">
        {active ? (
          <>
            <div className="note-editor-header">
              <div className="note-title-wrap">
                <label className="sr-only" htmlFor="note-title">
                  Note title
                </label>
                <input
                  id="note-title"
                  onChange={(event) => {
                    setTitle(event.target.value);
                    setSaveState("unsaved");
                  }}
                  readOnly={Boolean(snapshot.project.recovery)}
                  value={title}
                />
                <div className="note-context">
                  <span>{active.id}</span>
                  <span>
                    <CalendarClock aria-hidden="true" size={12} />
                    Updated {active.updatedAt.slice(0, 10)}
                  </span>
                  <span className={`save-state save-state--${saveState}`}>
                    {saveState === "saved"
                      ? "All changes saved"
                      : saveState === "saving"
                        ? "Saving…"
                        : "Unsaved changes"}
                  </span>
                </div>
              </div>
              <div className="note-actions">
                <button
                  aria-label={zen ? "Exit zen" : "Enter zen"}
                  onClick={onToggleZen}
                  type="button"
                >
                  {zen ? (
                    <X aria-hidden="true" size={16} />
                  ) : (
                    <Focus aria-hidden="true" size={16} />
                  )}
                  {zen ? "Exit zen" : "Enter zen"}
                </button>
                {!zen ? (
                  <button
                    aria-label="Hide notes sidebar"
                    disabled
                    title="Use Zen to hide the notes sidebar while preserving safety indicators."
                    type="button"
                  >
                    <PanelLeftClose aria-hidden="true" size={16} />
                  </button>
                ) : null}
                <button
                  className="primary-button"
                  disabled={
                    saveState === "saved" || Boolean(snapshot.project.recovery)
                  }
                  onClick={save}
                  type="button"
                >
                  <Save aria-hidden="true" size={15} />
                  Save
                </button>
              </div>
            </div>

            {snapshot.conflicts.some(
              (conflict) => conflict.ticketId === active.id,
            ) ? (
              <div className="inline-warning" role="status">
                <strong>Conflict requires attention</strong>
                <span>
                  The safety banner remains visible in Zen. Resolve before saving.
                </span>
              </div>
            ) : null}
            {snapshot.project.recovery ? (
              <div className="inline-warning" role="status">
                <strong>Recovery mode is read-only</strong>
                <span>Create a repaired copy before editing this Ticket.</span>
              </div>
            ) : null}

            <MarkdownComposer
              onChange={(value) => {
                setBody(value);
                setSaveState("unsaved");
              }}
              readOnly={Boolean(snapshot.project.recovery)}
              value={body}
            />

            <footer className="note-editor-footer">
              <span>
                {body.trim().split(/\s+/u).filter(Boolean).length} words
              </span>
              {!confirmDelete ? (
                <button
                  className="text-button danger-text"
                  disabled={Boolean(snapshot.project.recovery)}
                  onClick={() => setConfirmDelete(true)}
                  type="button"
                >
                  <Trash2 aria-hidden="true" size={14} />
                  Move to trash
                </button>
              ) : (
                <span className="delete-confirm">
                  Move this Ticket to the 30-day trash?
                  <button
                    className="danger-button"
                    onClick={() => onDelete(active.id)}
                    type="button"
                  >
                    Confirm
                  </button>
                  <button onClick={() => setConfirmDelete(false)} type="button">
                    Cancel
                  </button>
                </span>
              )}
            </footer>
          </>
        ) : (
          <div className="empty-state">
            <FilePlus2 aria-hidden="true" size={30} />
            <strong>No notes yet</strong>
            <p>Notes are ordinary Tickets with a focused Markdown surface.</p>
            <button className="primary-button" onClick={() => setCreating(true)} type="button">
              Create note
            </button>
          </div>
        )}
      </article>

      {creating ? (
        <div className="inline-popover" role="dialog" aria-label="Create note">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!newTitle.trim()) return;
              onCreate(
                newTitle.trim(),
                snapshot.columns[0]?.id ?? "col_backlog",
              );
              setNewTitle("");
              setCreating(false);
            }}
          >
            <strong>New note</strong>
            <p>This creates an ordinary Ticket in the first available Column.</p>
            <label>
              Title
              <input
                // eslint-disable-next-line jsx-a11y/no-autofocus -- focus title field in note editor
                autoFocus
                onChange={(event) => setNewTitle(event.target.value)}
                value={newTitle}
              />
            </label>
            <div className="button-row">
              <button className="primary-button" type="submit">
                Create note
              </button>
              <button onClick={() => setCreating(false)} type="button">
                Cancel
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </section>
  );
}
