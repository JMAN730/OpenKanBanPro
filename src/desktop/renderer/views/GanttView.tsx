import {
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Link2,
} from "lucide-react";
import { useMemo, useState } from "react";

import type { ProjectSnapshot, Ticket } from "../types";

type GanttScale = "day" | "week" | "month";
type GanttGroup = "status" | "epic" | "assignee";

interface GanttViewProps {
  snapshot: ProjectSnapshot;
  tickets: Ticket[];
  onOpen: (ticket: Ticket) => void;
  onSchedule: (
    ticket: Ticket,
    patch: { startDate: string; dueDate: string },
  ) => void;
}

const timelineStart = new Date("2026-07-14T12:00:00");
const timelineDays = 28;

function datePosition(value: string | null): number {
  if (!value) return 0;
  const time = new Date(`${value}T12:00:00`).getTime();
  const offset = (time - timelineStart.getTime()) / 86_400_000;
  return Math.max(0, Math.min(100, (offset / timelineDays) * 100));
}

function groupLabel(
  ticket: Ticket,
  group: GanttGroup,
  snapshot: ProjectSnapshot,
): string {
  if (group === "status")
    return (
      snapshot.columns.find((column) => column.id === ticket.columnId)?.title ??
      "Uncategorised"
    );
  if (group === "epic")
    return (
      snapshot.epics.find((epic) => epic.id === ticket.epicId)?.name ??
      "No epic"
    );
  return (
    snapshot.members.find((member) => member.id === ticket.assigneeId)?.name ??
    "Unassigned"
  );
}

export function GanttView({
  snapshot,
  tickets,
  onOpen,
  onSchedule,
}: GanttViewProps) {
  const [scale, setScale] = useState<GanttScale>(snapshot.settings.ganttScale);
  const [group, setGroup] = useState<GanttGroup>("status");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [offset, setOffset] = useState(0);
  const groups = useMemo(() => {
    const grouped = new Map<string, Ticket[]>();
    for (const ticket of tickets.filter(
      (item) => item.startDate || item.dueDate,
    )) {
      const label = groupLabel(ticket, group, snapshot);
      grouped.set(label, [...(grouped.get(label) ?? []), ticket]);
    }
    return [...grouped.entries()];
  }, [group, snapshot, tickets]);

  return (
    <section className="view-surface gantt-view">
      <header className="view-heading">
        <div>
          <p className="eyebrow">Schedule and dependencies</p>
          <h2>Timeline</h2>
          <p>Drag-safe scheduling with precise field alternatives.</p>
        </div>
        <label className="field-inline">
          <span>Group by</span>
          <select
            onChange={(event) => setGroup(event.target.value as GanttGroup)}
            value={group}
          >
            <option value="status">Status</option>
            <option value="epic">Epic</option>
            <option value="assignee">Assignee</option>
          </select>
        </label>
        <div className="segmented-control" aria-label="Gantt scale">
          {(["day", "week", "month"] as const).map((item) => (
            <button
              aria-pressed={scale === item}
              key={item}
              onClick={() => setScale(item)}
              type="button"
            >
              {item}
            </button>
          ))}
        </div>
        <div className="calendar-nav">
          <button
            aria-label="Previous timeline period"
            onClick={() => setOffset((value) => value - 1)}
            type="button"
          >
            <ChevronLeft aria-hidden="true" size={15} />
          </button>
          <button onClick={() => setOffset(0)} type="button">
            Today
          </button>
          <button
            aria-label="Next timeline period"
            onClick={() => setOffset((value) => value + 1)}
            type="button"
          >
            <ChevronRight aria-hidden="true" size={15} />
          </button>
        </div>
      </header>

      <div className="gantt-shell">
        <div className="gantt-labels">
          <div className="gantt-axis-label">Ticket</div>
          {groups.map(([label, items]) => (
            <section key={label}>
              <button
                aria-expanded={!collapsed.has(label)}
                onClick={() =>
                  setCollapsed((current) => {
                    const next = new Set(current);
                    if (next.has(label)) next.delete(label);
                    else next.add(label);
                    return next;
                  })
                }
                type="button"
              >
                <ChevronDown aria-hidden="true" size={14} />
                <strong>{label}</strong>
                <span>{items.length}</span>
              </button>
              {!collapsed.has(label)
                ? items.map((ticket) => (
                    <button
                      className="gantt-ticket-label"
                      key={ticket.id}
                      onClick={() => onOpen(ticket)}
                      type="button"
                    >
                      <span className={`priority-dot priority-dot--${ticket.priority}`} />
                      <span>
                        <strong>{ticket.title}</strong>
                        <small>{ticket.id}</small>
                      </span>
                    </button>
                  ))
                : null}
            </section>
          ))}
        </div>
        <div className="gantt-timeline">
          <div className="gantt-axis">
            {Array.from({ length: scale === "month" ? 4 : scale === "week" ? 8 : 14 }, (_, index) => (
              <span key={index}>
                {scale === "month"
                  ? `M${index + 1 + offset}`
                  : scale === "week"
                    ? `W${index + 29 + offset}`
                    : `${index + 14 + offset}`}
              </span>
            ))}
          </div>
          <div className="today-marker" style={{ left: "40%" }}>
            <span>Today</span>
          </div>
          {groups.map(([label, items]) => (
            <section className="gantt-timeline-group" key={label}>
              <div className="gantt-group-row" />
              {!collapsed.has(label)
                ? items.map((ticket) => {
                    const left = datePosition(ticket.startDate ?? ticket.dueDate);
                    const right = datePosition(ticket.dueDate ?? ticket.startDate);
                    const width = Math.max(5, right - left + 3.5);
                    return (
                      <div className="gantt-row" key={ticket.id}>
                        <button
                          aria-label={`Open ${ticket.title}`}
                          className={`gantt-bar priority-${ticket.priority}`}
                          onClick={() => onOpen(ticket)}
                          style={{ left: `${left}%`, width: `${width}%` }}
                          title={`${ticket.startDate ?? "Unscheduled"} to ${ticket.dueDate ?? "Open ended"}`}
                          type="button"
                        >
                          {ticket.title}
                        </button>
                        <button
                          aria-label={`Move ${ticket.title} one day later`}
                          className="gantt-nudge"
                          onClick={() => {
                            const start = new Date(
                              `${ticket.startDate ?? ticket.dueDate ?? "2026-07-25"}T12:00:00`,
                            );
                            const due = new Date(
                              `${ticket.dueDate ?? ticket.startDate ?? "2026-07-25"}T12:00:00`,
                            );
                            start.setDate(start.getDate() + 1);
                            due.setDate(due.getDate() + 1);
                            onSchedule(ticket, {
                              startDate: start.toISOString().slice(0, 10),
                              dueDate: due.toISOString().slice(0, 10),
                            });
                          }}
                          title="Keyboard alternative: move one day later"
                          type="button"
                        >
                          +1d
                        </button>
                      </div>
                    );
                  })
                : null}
            </section>
          ))}
        </div>
      </div>

      <footer className="gantt-footer">
        <div className="dependency-legend">
          <span>
            <Link2 aria-hidden="true" size={14} />
            Blocks
          </span>
          <span>Relates</span>
          <span>Parent</span>
          <span className="danger-text">Cycle detected</span>
        </div>
        <aside className="unscheduled-gantt">
          <CalendarRange aria-hidden="true" size={16} />
          <strong>Unscheduled tray</strong>
          {tickets.filter((ticket) => !ticket.startDate && !ticket.dueDate).map((ticket) => (
            <button key={ticket.id} onClick={() => onOpen(ticket)} type="button">
              {ticket.title}
            </button>
          ))}
        </aside>
      </footer>
    </section>
  );
}
