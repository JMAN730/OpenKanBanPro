import {
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Circle,
  Plus,
} from "lucide-react";
import { useMemo, useState } from "react";

import type { ProjectSnapshot, Ticket } from "../types";

type Grouping = "status" | "priority" | "type" | "assignee" | "sprint" | "none";

interface ListViewProps {
  snapshot: ProjectSnapshot;
  tickets: Ticket[];
  selectionMode: boolean;
  selectedIds: Set<string>;
  onSelect: (ticketId: string) => void;
  onOpen: (ticket: Ticket) => void;
  onCreate: (title: string, columnId: string) => void;
}

function groupName(
  grouping: Grouping,
  ticket: Ticket,
  snapshot: ProjectSnapshot,
): string {
  switch (grouping) {
    case "status":
      return (
        snapshot.columns.find((column) => column.id === ticket.columnId)?.title ??
        "Uncategorised"
      );
    case "priority":
      return ticket.priority;
    case "type":
      return ticket.type;
    case "assignee":
      return (
        snapshot.members.find((member) => member.id === ticket.assigneeId)?.name ??
        "Unassigned"
      );
    case "sprint":
      return (
        snapshot.sprints.find((sprint) => sprint.id === ticket.sprintId)?.name ??
        "No sprint"
      );
    case "none":
      return "All tickets";
  }
}

export function ListView({
  snapshot,
  tickets,
  selectionMode,
  selectedIds,
  onSelect,
  onOpen,
  onCreate,
}: ListViewProps) {
  const [grouping, setGrouping] = useState<Grouping>("status");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const groups = useMemo(() => {
    const next = new Map<string, Ticket[]>();
    for (const ticket of tickets) {
      const key = groupName(grouping, ticket, snapshot);
      next.set(key, [...(next.get(key) ?? []), ticket]);
    }
    return [...next.entries()];
  }, [grouping, snapshot, tickets]);

  return (
    <section className="view-surface list-view">
      <header className="view-heading">
        <div>
          <p className="eyebrow">Readable at a glance</p>
          <h2>Ticket list</h2>
          <p>Scan structured work without losing the underlying Markdown.</p>
        </div>
        <label className="field-inline">
          <span>Group by</span>
          <select
            onChange={(event) => setGrouping(event.target.value as Grouping)}
            value={grouping}
          >
            <option value="status">Status</option>
            <option value="priority">Priority</option>
            <option value="type">Type</option>
            <option value="assignee">Assignee</option>
            <option value="sprint">Sprint</option>
            <option value="none">No grouping</option>
          </select>
        </label>
      </header>
      <div className="list-table" role="table" aria-label="Tickets">
        <div className="list-table-head" role="row">
          <span role="columnheader">Ticket</span>
          <span role="columnheader">Assignee</span>
          <span role="columnheader">Priority</span>
          <span role="columnheader">Due</span>
          <span role="columnheader">Progress</span>
        </div>
        {groups.map(([name, items]) => {
          const isCollapsed = collapsed.has(name);
          return (
            <section className="list-group" key={name}>
              <button
                aria-expanded={!isCollapsed}
                className="list-group-header"
                onClick={() =>
                  setCollapsed((current) => {
                    const next = new Set(current);
                    if (next.has(name)) next.delete(name);
                    else next.add(name);
                    return next;
                  })
                }
                type="button"
              >
                {isCollapsed ? (
                  <ChevronRight aria-hidden="true" size={15} />
                ) : (
                  <ChevronDown aria-hidden="true" size={15} />
                )}
                <strong>{name}</strong>
                <span>{items.length}</span>
              </button>
              {!isCollapsed
                ? items.map((ticket) => {
                    const member = snapshot.members.find(
                      (item) => item.id === ticket.assigneeId,
                    );
                    const complete = ticket.subtasks.filter(
                      (subtask) => subtask.done,
                    ).length;
                    return (
                      <div className="list-row" key={ticket.id} role="row">
                        <span className="list-ticket-title" role="cell">
                          {selectionMode ? (
                            <input
                              aria-label={`Select ${ticket.title}`}
                              checked={selectedIds.has(ticket.id)}
                              onChange={() => onSelect(ticket.id)}
                              type="checkbox"
                            />
                          ) : (
                            <Circle aria-hidden="true" size={14} />
                          )}
                          <button
                            aria-label={`Open ${ticket.title}`}
                            onClick={() => onOpen(ticket)}
                            type="button"
                          >
                            <strong>{ticket.title}</strong>
                            <small>{ticket.id}</small>
                          </button>
                        </span>
                        <span role="cell">
                          {member ? (
                            <>
                              <span className="member-avatar">{member.initials}</span>
                              {member.name}
                            </>
                          ) : (
                            <span className="muted">Unassigned</span>
                          )}
                        </span>
                        <span role="cell">
                          <span
                            className={`priority-pill priority-pill--${ticket.priority}`}
                          >
                            {ticket.priority}
                          </span>
                        </span>
                        <span role="cell">
                          {ticket.dueDate ? (
                            <>
                              <CalendarDays aria-hidden="true" size={14} />
                              {ticket.dueDate}
                            </>
                          ) : (
                            <span className="muted">No date</span>
                          )}
                        </span>
                        <span role="cell">
                          {ticket.subtasks.length
                            ? `${complete}/${ticket.subtasks.length}`
                            : "—"}
                        </span>
                      </div>
                    );
                  })
                : null}
            </section>
          );
        })}
        {!tickets.length ? (
          <div className="empty-state">
            <Circle aria-hidden="true" size={28} />
            <strong>No matching tickets</strong>
            <p>Clear a filter or add the first ticket to this view.</p>
          </div>
        ) : null}
      </div>
      <footer className="list-add">
        {adding ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!title.trim()) return;
              onCreate(title.trim(), snapshot.columns[0]?.id ?? "col_backlog");
              setTitle("");
              setAdding(false);
            }}
          >
            <label htmlFor="list-new-ticket">Ticket title</label>
            <input
              // eslint-disable-next-line jsx-a11y/no-autofocus -- focus list quick-add title
              autoFocus
              id="list-new-ticket"
              onChange={(event) => setTitle(event.target.value)}
              value={title}
            />
            <button className="primary-button" type="submit">
              Add ticket
            </button>
            <button onClick={() => setAdding(false)} type="button">
              Cancel
            </button>
          </form>
        ) : (
          <button onClick={() => setAdding(true)} type="button">
            <Plus aria-hidden="true" size={15} />
            Add ticket
          </button>
        )}
      </footer>
    </section>
  );
}
