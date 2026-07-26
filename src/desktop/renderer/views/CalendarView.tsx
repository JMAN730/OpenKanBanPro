import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useMemo, useState } from "react";

import type { ProjectSnapshot, Ticket } from "../types";

type Scale = "month" | "week" | "day";

interface CalendarViewProps {
  snapshot: ProjectSnapshot;
  tickets: Ticket[];
  onOpen: (ticket: Ticket) => void;
  onCreate: (title: string, columnId: string, startDate?: string) => void;
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function startOfWeek(date: Date): Date {
  const copy = new Date(date);
  copy.setDate(copy.getDate() - copy.getDay());
  copy.setHours(12, 0, 0, 0);
  return copy;
}

export function CalendarView({
  snapshot,
  tickets,
  onOpen,
  onCreate,
}: CalendarViewProps) {
  const [scale, setScale] = useState<Scale>("month");
  const [cursor, setCursor] = useState(new Date("2026-07-25T12:00:00"));
  const [draftDate, setDraftDate] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");

  const days = useMemo(() => {
    if (scale === "day") return [cursor];
    const first =
      scale === "week"
        ? startOfWeek(cursor)
        : startOfWeek(new Date(cursor.getFullYear(), cursor.getMonth(), 1, 12));
    const count = scale === "week" ? 7 : 42;
    return Array.from({ length: count }, (_, index) => {
      const day = new Date(first);
      day.setDate(first.getDate() + index);
      return day;
    }).filter(
      (day) =>
        snapshot.settings.showWeekends ||
        (day.getDay() !== 0 && day.getDay() !== 6),
    );
  }, [cursor, scale, snapshot.settings.showWeekends]);

  const move = (direction: -1 | 1): void => {
    const next = new Date(cursor);
    if (scale === "month") next.setMonth(next.getMonth() + direction);
    else if (scale === "week") next.setDate(next.getDate() + direction * 7);
    else next.setDate(next.getDate() + direction);
    setCursor(next);
  };

  return (
    <section className="view-surface calendar-view">
      <header className="view-heading calendar-heading">
        <div>
          <p className="eyebrow">Dates with context</p>
          <h2>
            {new Intl.DateTimeFormat("en-US", {
              month: "long",
              year: "numeric",
            }).format(cursor)}
          </h2>
        </div>
        <div className="segmented-control" aria-label="Calendar scale">
          {(["month", "week", "day"] as const).map((item) => (
            <button
              aria-pressed={scale === item}
              key={item}
              onClick={() => setScale(item)}
              type="button"
            >
              {item[0]?.toUpperCase()}
              {item.slice(1)}
            </button>
          ))}
        </div>
        <div className="calendar-nav">
          <button aria-label="Previous period" onClick={() => move(-1)} type="button">
            <ChevronLeft aria-hidden="true" size={16} />
          </button>
          <button
            onClick={() => setCursor(new Date("2026-07-25T12:00:00"))}
            type="button"
          >
            Today
          </button>
          <button aria-label="Next period" onClick={() => move(1)} type="button">
            <ChevronRight aria-hidden="true" size={16} />
          </button>
        </div>
      </header>

      <div
        className={`calendar-grid calendar-grid--${scale}`}
        style={
          {
            "--calendar-columns":
              scale === "day"
                ? 1
                : snapshot.settings.showWeekends
                  ? 7
                  : 5,
          } as React.CSSProperties
        }
      >
        {scale !== "day"
          ? days.slice(0, snapshot.settings.showWeekends ? 7 : 5).map((day) => (
              <div className="weekday" key={`weekday-${isoDate(day)}`}>
                {new Intl.DateTimeFormat("en-US", { weekday: "short" }).format(day)}
              </div>
            ))
          : null}
        {days.map((day) => {
          const key = isoDate(day);
          const scheduled = tickets.filter(
            (ticket) => ticket.startDate === key || ticket.dueDate === key,
          );
          const outside =
            scale === "month" && day.getMonth() !== cursor.getMonth();
          return (
            <article
              className={`calendar-day${outside ? " is-outside" : ""}${key === "2026-07-25" ? " is-today" : ""}`}
              key={key}
            >
              <header>
                <time dateTime={key}>
                  {scale === "day"
                    ? new Intl.DateTimeFormat("en-US", {
                        weekday: "long",
                        month: "long",
                        day: "numeric",
                      }).format(day)
                    : day.getDate()}
                </time>
                <button
                  aria-label={`Create ticket on ${key}`}
                  onClick={() => setDraftDate(key)}
                  type="button"
                >
                  <Plus aria-hidden="true" size={13} />
                </button>
              </header>
              <div className="calendar-events">
                {scheduled.slice(0, scale === "month" ? 3 : 8).map((ticket) => (
                  <button
                    className={`calendar-event priority-${ticket.priority}`}
                    key={ticket.id}
                    onClick={() => onOpen(ticket)}
                    type="button"
                  >
                    <span />
                    {ticket.title}
                  </button>
                ))}
                {scheduled.length > 3 && scale === "month" ? (
                  <span className="more-events">+{scheduled.length - 3} more</span>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>

      <aside className="unscheduled-tray">
        <div>
          <p className="eyebrow">Unscheduled</p>
          <strong>
            {tickets.filter((ticket) => !ticket.startDate && !ticket.dueDate).length}{" "}
            tickets
          </strong>
        </div>
        {tickets
          .filter((ticket) => !ticket.startDate && !ticket.dueDate)
          .map((ticket) => (
            <button key={ticket.id} onClick={() => onOpen(ticket)} type="button">
              {ticket.title}
            </button>
          ))}
      </aside>

      {draftDate ? (
        <div className="inline-popover" role="dialog" aria-label="Create dated ticket">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!draftTitle.trim()) return;
              onCreate(
                draftTitle.trim(),
                snapshot.columns[0]?.id ?? "col_backlog",
                draftDate,
              );
              setDraftDate(null);
              setDraftTitle("");
            }}
          >
            <strong>Create on {draftDate}</strong>
            <label>
              Title
              <input
                // eslint-disable-next-line jsx-a11y/no-autofocus -- focus calendar quick-add title
                autoFocus
                onChange={(event) => setDraftTitle(event.target.value)}
                value={draftTitle}
              />
            </label>
            <div className="button-row">
              <button className="primary-button" type="submit">
                Create ticket
              </button>
              <button onClick={() => setDraftDate(null)} type="button">
                Cancel
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </section>
  );
}
