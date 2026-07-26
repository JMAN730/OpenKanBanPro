import {
  ChevronDown,
  ChevronRight,
  MoreHorizontal,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import { useMemo, useState } from "react";

import { TicketCard } from "./TicketCard";
import type { Column, Member, ProjectSnapshot, Ticket } from "../types";

interface BoardViewProps {
  snapshot: ProjectSnapshot;
  tickets: Ticket[];
  selectionMode: boolean;
  selectedIds: Set<string>;
  onSelect: (ticketId: string) => void;
  onOpen: (ticket: Ticket) => void;
  onMove: (ticketId: string, columnId: string) => void;
  onCreate: (title: string, columnId: string) => void;
  onCreateColumn: (title: string) => void;
  onColumnCollapse: (column: Column) => void;
}

type SortKey = "manual" | "title" | "priority" | "due";

const priorityOrder: Record<Ticket["priority"], number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  none: 4,
};

function sortedTickets(tickets: Ticket[], sort: SortKey): Ticket[] {
  return [...tickets].sort((left, right) => {
    if (sort === "title") return left.title.localeCompare(right.title);
    if (sort === "priority")
      return priorityOrder[left.priority] - priorityOrder[right.priority];
    if (sort === "due")
      return (left.dueDate ?? "9999").localeCompare(right.dueDate ?? "9999");
    return left.rank.localeCompare(right.rank);
  });
}

interface BoardColumnProps {
  column: Column;
  columns: Column[];
  tickets: Ticket[];
  members: Member[];
  sessions: ProjectSnapshot["sessions"];
  selectionMode: boolean;
  selectedIds: Set<string>;
  onSelect: (ticketId: string) => void;
  onOpen: (ticket: Ticket) => void;
  onMove: (ticketId: string, columnId: string) => void;
  onCreate: (title: string, columnId: string) => void;
  onCollapse: () => void;
}

function BoardColumn({
  column,
  columns,
  tickets,
  members,
  sessions,
  selectionMode,
  selectedIds,
  onSelect,
  onOpen,
  onMove,
  onCreate,
  onCollapse,
}: BoardColumnProps) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [sort, setSort] = useState<SortKey>("manual");
  const ordered = useMemo(() => sortedTickets(tickets, sort), [sort, tickets]);
  const index = columns.findIndex((item) => item.id === column.id);
  const previous = columns[Math.max(0, index - 1)] ?? column;
  const next = columns[Math.min(columns.length - 1, index + 1)] ?? column;

  const submit = (): void => {
    const trimmed = title.trim();
    if (!trimmed) return;
    onCreate(trimmed, column.id);
    setTitle("");
    setAdding(false);
  };

  if (column.collapsed) {
    return (
      <section className="board-column board-column--collapsed">
        <button
          aria-label={`Expand ${column.title}`}
          onClick={onCollapse}
          type="button"
        >
          <ChevronRight aria-hidden="true" size={15} />
          <strong>{column.title}</strong>
          <span>{tickets.length}</span>
        </button>
      </section>
    );
  }

  return (
    <section
      className="board-column"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        const ticketId = event.dataTransfer.getData("application/x-open-kanban-ticket");
        if (ticketId) onMove(ticketId, column.id);
      }}
      style={{ "--column-accent": column.color } as React.CSSProperties}
    >
      <header className="column-header">
        <button
          aria-label={`Collapse ${column.title}`}
          onClick={onCollapse}
          type="button"
        >
          <ChevronDown aria-hidden="true" size={15} />
        </button>
        <span className="column-color" />
        <h2>{column.title}</h2>
        <span className="column-count">{tickets.length}</span>
        <label className="column-sort">
          <span className="sr-only">Sort {column.title}</span>
          <SlidersHorizontal aria-hidden="true" size={14} />
          <select
            aria-label={`Sort ${column.title}`}
            onChange={(event) => setSort(event.target.value as SortKey)}
            value={sort}
          >
            <option value="manual">Manual order</option>
            <option value="title">Title</option>
            <option value="priority">Priority</option>
            <option value="due">Due date</option>
          </select>
        </label>
        <button aria-label={`${column.title} options`} disabled title="Column rename and removal are available from the native context menu." type="button">
          <MoreHorizontal aria-hidden="true" size={16} />
        </button>
      </header>
      <div className="ticket-stack">
        {ordered.map((ticket) => (
          <TicketCard
            hasSession={sessions.some(
              (session) =>
                session.ticketId === ticket.id &&
                session.state !== "closed" &&
                session.state !== "failed",
            )}
            key={ticket.id}
            member={members.find((member) => member.id === ticket.assigneeId)}
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData(
                "application/x-open-kanban-ticket",
                ticket.id,
              );
            }}
            onMoveLeft={() => onMove(ticket.id, previous.id)}
            onMoveRight={() => onMove(ticket.id, next.id)}
            onOpen={() => onOpen(ticket)}
            onSelect={() => onSelect(ticket.id)}
            selected={selectedIds.has(ticket.id)}
            selectionMode={selectionMode}
            ticket={ticket}
          />
        ))}
        {!tickets.length ? (
          <div className="column-empty">
            <span />
            <p>No tickets here</p>
            <small>Drop one here or create the next piece of work.</small>
          </div>
        ) : null}
      </div>
      <footer className="column-footer">
        {adding ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <label className="sr-only" htmlFor={`new-${column.id}`}>
              New ticket title in {column.title}
            </label>
            <input
              // eslint-disable-next-line jsx-a11y/no-autofocus -- focus inline board title edit
              autoFocus
              id={`new-${column.id}`}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="A clear, useful title…"
              value={title}
            />
            <div>
              <button className="primary-button" disabled={!title.trim()} type="submit">
                Add ticket
              </button>
              <button onClick={() => setAdding(false)} type="button">
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <button
            className="add-ticket-inline"
            onClick={() => setAdding(true)}
            type="button"
          >
            <Plus aria-hidden="true" size={15} />
            Add ticket
          </button>
        )}
      </footer>
    </section>
  );
}

export function BoardView({
  snapshot,
  tickets,
  selectionMode,
  selectedIds,
  onSelect,
  onOpen,
  onMove,
  onCreate,
  onCreateColumn,
  onColumnCollapse,
}: BoardViewProps) {
  const [addingColumn, setAddingColumn] = useState(false);
  const [columnTitle, setColumnTitle] = useState("");
  const columns = [...snapshot.columns].sort((a, b) => a.order - b.order);
  return (
    <div className="board-layout">
      <div className="board-scroll" aria-label="Board columns">
        {columns.map((column) => (
          <BoardColumn
            column={column}
            columns={columns}
            key={column.id}
            members={snapshot.members}
            onCollapse={() => onColumnCollapse(column)}
            onCreate={onCreate}
            onMove={onMove}
            onOpen={onOpen}
            onSelect={onSelect}
            selectedIds={selectedIds}
            selectionMode={selectionMode}
            sessions={snapshot.sessions}
            tickets={tickets.filter((ticket) => ticket.columnId === column.id)}
          />
        ))}
        <section className="add-column">
          {addingColumn ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (!columnTitle.trim()) return;
                onCreateColumn(columnTitle.trim());
                setColumnTitle("");
                setAddingColumn(false);
              }}
            >
              <label htmlFor="new-column-title">Column name</label>
              <input
                // eslint-disable-next-line jsx-a11y/no-autofocus -- focus new column title field
                autoFocus
                id="new-column-title"
                onChange={(event) => setColumnTitle(event.target.value)}
                value={columnTitle}
              />
              <div>
                <button className="primary-button" type="submit">
                  Add column
                </button>
                <button onClick={() => setAddingColumn(false)} type="button">
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <button onClick={() => setAddingColumn(true)} type="button">
              <Plus aria-hidden="true" size={16} />
              Add column
            </button>
          )}
        </section>
      </div>
      <aside className="planning-rail" aria-label="Planning overview">
        <p className="eyebrow">Current sprint</p>
        <h2>{snapshot.sprints[0]?.name ?? "No active sprint"}</h2>
        <p>{snapshot.sprints[0]?.endDate ? `Ends ${snapshot.sprints[0].endDate}` : "Create a sprint in project settings."}</p>
        <div className="sprint-progress">
          <span style={{ width: "62%" }} />
        </div>
        <dl>
          <div>
            <dt>Complete</dt>
            <dd>{snapshot.tickets.filter((ticket) => ticket.completedAt).length}</dd>
          </div>
          <div>
            <dt>Open</dt>
            <dd>{snapshot.tickets.filter((ticket) => !ticket.completedAt).length}</dd>
          </div>
        </dl>
        <div className="epic-summary">
          <p className="eyebrow">Epic momentum</p>
          {snapshot.epics.map((epic) => {
            const epicTickets = snapshot.tickets.filter(
              (ticket) => ticket.epicId === epic.id,
            );
            const completed = epicTickets.filter(
              (ticket) => ticket.completedAt,
            ).length;
            return (
              <div key={epic.id}>
                <span style={{ background: epic.color }} />
                <strong>{epic.name}</strong>
                <small>
                  {epicTickets.length
                    ? Math.round((completed / epicTickets.length) * 100)
                    : 0}
                  %
                </small>
              </div>
            );
          })}
        </div>
      </aside>
    </div>
  );
}
