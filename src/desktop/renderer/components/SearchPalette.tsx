import { ArrowRight, FileText, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Dialog } from "./Dialog";
import type { ProjectSnapshot, Ticket, ViewId } from "../types";

const viewResults: Array<{ id: ViewId; label: string; hint: string }> = [
  { id: "board", label: "Board", hint: "Visual workflow" },
  { id: "list", label: "List", hint: "Grouped ticket rows" },
  { id: "calendar", label: "Calendar", hint: "Dates and schedule" },
  { id: "notes", label: "Notes", hint: "Markdown focus" },
  { id: "gantt", label: "Gantt", hint: "Timeline and dependencies" },
  { id: "team", label: "Team", hint: "Members and reporting lines" },
  { id: "graph", label: "Graph", hint: "Ticket relationships" },
];

interface SearchPaletteProps {
  snapshot: ProjectSnapshot;
  onClose: () => void;
  onOpenTicket: (ticket: Ticket) => void;
  onView: (view: ViewId) => void;
}

export function SearchPalette({
  snapshot,
  onClose,
  onOpenTicket,
  onView,
}: SearchPaletteProps) {
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    searchRef.current?.focus();
  }, []);
  const normalized = query.trim().toLocaleLowerCase();
  const tickets = useMemo(
    () =>
      normalized.length < 2
        ? snapshot.tickets.slice(0, 5)
        : snapshot.tickets
            .filter((ticket) =>
              [
                ticket.id,
                ticket.title,
                ticket.body,
                ticket.tags.join(" "),
                ticket.subtasks.map((subtask) => subtask.title).join(" "),
                ticket.attachments.map((attachment) => attachment.name).join(" "),
              ]
                .join(" ")
                .toLocaleLowerCase()
                .includes(normalized),
            )
            .slice(0, 20),
    [normalized, snapshot.tickets],
  );
  const views = viewResults.filter((view) =>
    view.label.toLocaleLowerCase().includes(normalized),
  );

  return (
    <Dialog
      className="search-dialog"
      description="Open a ticket or move to a view. Project content never leaves this device."
      onClose={onClose}
      title="Search and navigate"
    >
      <div className="palette-search">
        <Search aria-hidden="true" size={18} />
        <input
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search title, ID, body, tag, subtask, attachment…"
          ref={searchRef}
          role="searchbox"
          value={query}
        />
        <kbd>Esc</kbd>
      </div>

      <div className="palette-results" role="listbox" aria-label="Search results">
        {views.length && normalized ? (
          <section aria-label="Views">
            <p className="result-group-label">Views</p>
            {views.map((view) => (
              <button
                aria-selected={false}
                key={view.id}
                onClick={() => {
                  onView(view.id);
                  onClose();
                }}
                role="option"
                type="button"
              >
                <span className="result-icon">
                  <ArrowRight aria-hidden="true" size={15} />
                </span>
                <span>
                  <strong>{view.label}</strong>
                  <small>{view.hint}</small>
                </span>
              </button>
            ))}
          </section>
        ) : null}

        <section aria-label="Tickets">
          <div className="result-group-label">
            <span>{normalized ? "Tickets" : "Recently active"}</span>
            <span>{tickets.length} results</span>
          </div>
          {tickets.length ? (
            tickets.map((ticket) => {
              const subtaskMatch = ticket.subtasks.some((subtask) =>
                subtask.title.toLocaleLowerCase().includes(normalized),
              );
              return (
                <button
                  aria-label={`${ticket.title}, ${ticket.id}${subtaskMatch ? ", subtask match" : ""}`}
                  aria-selected={false}
                  key={ticket.id}
                  onClick={() => {
                    onOpenTicket(ticket);
                    onClose();
                  }}
                  role="option"
                  type="button"
                >
                  <span className="result-icon">
                    <FileText aria-hidden="true" size={15} />
                  </span>
                  <span>
                    <strong>{ticket.title}</strong>
                    <small>
                      {ticket.id} · {ticket.priority}
                      {subtaskMatch ? " · Subtask match" : ""}
                    </small>
                  </span>
                  <ArrowRight aria-hidden="true" size={15} />
                </button>
              );
            })
          ) : (
            <div className="empty-state compact-empty">
              <Search aria-hidden="true" size={24} />
              <strong>No local matches</strong>
              <p>Try a title, Ticket ID, tag, assignee, or attachment name.</p>
            </div>
          )}
        </section>
      </div>
      <footer className="palette-footer">
        <span>
          <kbd>↑</kbd>
          <kbd>↓</kbd> navigate
        </span>
        <span>
          <kbd>↵</kbd> open
        </span>
        <span>Indexed locally</span>
      </footer>
    </Dialog>
  );
}
