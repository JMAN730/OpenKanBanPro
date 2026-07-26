import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Circle,
  MessageCircle,
  Paperclip,
  PlaySquare,
} from "lucide-react";

import type { Member, Ticket } from "../types";

interface TicketCardProps {
  ticket: Ticket;
  member: Member | undefined;
  selectionMode: boolean;
  selected: boolean;
  hasSession: boolean;
  onOpen: () => void;
  onSelect: () => void;
  onDragStart?: (event: React.DragEvent<HTMLElement>) => void;
  onMoveLeft: () => void;
  onMoveRight: () => void;
}

export function TicketCard({
  ticket,
  member,
  selectionMode,
  selected,
  hasSession,
  onOpen,
  onSelect,
  onDragStart,
  onMoveLeft,
  onMoveRight,
}: TicketCardProps) {
  const completed = ticket.completedAt !== null;
  const doneSubtasks = ticket.subtasks.filter((subtask) => subtask.done).length;
  return (
    <article
      className={`ticket-card priority-${ticket.priority}${selected ? " is-selected" : ""}`}
      draggable={!selectionMode}
      onDragStart={onDragStart}
    >
      <div className="ticket-card-topline">
        {selectionMode ? (
          <label className="selection-checkbox">
            <input
              aria-label={`Select ${ticket.title}`}
              checked={selected}
              onChange={onSelect}
              type="checkbox"
            />
          </label>
        ) : (
          <span className={`priority-pill priority-pill--${ticket.priority}`}>
            {ticket.priority}
          </span>
        )}
        <span className="ticket-id">{ticket.id}</span>
      </div>
      <button
        aria-label={`Open ${ticket.title}`}
        className="ticket-title-button"
        onClick={onOpen}
        type="button"
      >
        <span className="ticket-icon" aria-hidden="true">
          {completed ? <CheckCircle2 size={17} /> : <Circle size={17} />}
        </span>
        <strong>{ticket.title}</strong>
      </button>
      {ticket.tags.length ? (
        <div className="tag-row">
          {ticket.tags.slice(0, 3).map((tag) => (
            <span key={tag}>#{tag}</span>
          ))}
        </div>
      ) : null}
      {ticket.subtasks.length ? (
        <div
          aria-label={`${doneSubtasks} of ${ticket.subtasks.length} subtasks complete`}
          className="subtask-progress"
        >
          <span
            style={{
              width: `${Math.round((doneSubtasks / ticket.subtasks.length) * 100)}%`,
            }}
          />
        </div>
      ) : null}
      <footer className="ticket-card-footer">
        <div className="ticket-badges">
          {ticket.dueDate ? (
            <span title={`Due ${ticket.dueDate}`}>
              <CalendarDays aria-hidden="true" size={13} />
              {new Intl.DateTimeFormat("en", {
                month: "short",
                day: "numeric",
              }).format(new Date(`${ticket.dueDate}T12:00:00`))}
            </span>
          ) : null}
          {ticket.comments.length ? (
            <span title={`${ticket.comments.length} comments`}>
              <MessageCircle aria-hidden="true" size={13} />
              {ticket.comments.length}
            </span>
          ) : null}
          {ticket.attachments.length ? (
            <span title={`${ticket.attachments.length} attachments`}>
              <Paperclip aria-hidden="true" size={13} />
              {ticket.attachments.length}
            </span>
          ) : null}
          {hasSession ? (
            <span title="Active or resumable session">
              <PlaySquare aria-hidden="true" size={13} />
            </span>
          ) : null}
        </div>
        {member ? (
          <span className="member-avatar" title={member.name}>
            {member.initials}
          </span>
        ) : (
          <span className="unassigned-avatar" title="Unassigned">
            ·
          </span>
        )}
      </footer>
      <div className="keyboard-move-controls">
        <button
          aria-label={`Move ${ticket.title} left`}
          onClick={onMoveLeft}
          title="Move to previous column"
          type="button"
        >
          <ArrowLeft aria-hidden="true" size={13} />
        </button>
        <button
          aria-label={`Move ${ticket.title} right`}
          onClick={onMoveRight}
          title="Move to next column"
          type="button"
        >
          <ArrowRight aria-hidden="true" size={13} />
        </button>
      </div>
    </article>
  );
}
