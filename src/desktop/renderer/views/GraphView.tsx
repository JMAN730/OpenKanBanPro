import {
  Focus,
  LocateFixed,
  Network,
  Pin,
  PinOff,
  Search,
} from "lucide-react";
import { useMemo, useState } from "react";

import type { ProjectSnapshot, Ticket } from "../types";

type ColorMode = "status" | "epic" | "priority" | "tag";
type Density = "tight" | "balanced" | "spread";
type LabelMode = "auto" | "all" | "off";

interface GraphViewProps {
  snapshot: ProjectSnapshot;
  tickets: Ticket[];
  onOpen: (ticket: Ticket) => void;
}

const positions = [
  [22, 24],
  [49, 18],
  [75, 30],
  [34, 52],
  [64, 58],
  [20, 76],
  [84, 74],
] as const;

function nodeColor(
  ticket: Ticket,
  mode: ColorMode,
  snapshot: ProjectSnapshot,
): string {
  if (mode === "epic")
    return (
      snapshot.epics.find((epic) => epic.id === ticket.epicId)?.color ??
      "#7d8294"
    );
  if (mode === "status")
    return (
      snapshot.columns.find((column) => column.id === ticket.columnId)?.color ??
      "#7d8294"
    );
  if (mode === "priority")
    return {
      critical: "#ff806f",
      high: "#ffb86b",
      medium: "#a8b4d4",
      low: "#8ad7c1",
      none: "#7d8294",
    }[ticket.priority];
  return ticket.tags[0] ? "#9a8cf4" : "#7d8294";
}

export function GraphView({ snapshot, tickets, onOpen }: GraphViewProps) {
  const [query, setQuery] = useState("");
  const [colorMode, setColorMode] = useState<ColorMode>("status");
  const [density, setDensity] = useState<Density>("balanced");
  const [labelMode, setLabelMode] = useState<LabelMode>("auto");
  const [hideOrphans, setHideOrphans] = useState(false);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [focusDepth, setFocusDepth] = useState(2);
  const [pinned, setPinned] = useState<Set<string>>(new Set());
  const [fitTick, setFitTick] = useState(0);
  const [overlays, setOverlays] = useState({
    links: true,
    subtasks: true,
    tags: false,
    assignee: false,
  });

  const nodes = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    return tickets.filter((ticket) => {
      const matches =
        !normalized ||
        `${ticket.title} ${ticket.id} ${ticket.tags.join(" ")}`
          .toLocaleLowerCase()
          .includes(normalized);
      const related =
        ticket.links.length ||
        tickets.some((candidate) =>
          candidate.links.some((link) => link.targetId === ticket.id),
        );
      return matches && (!hideOrphans || related);
    });
  }, [hideOrphans, query, tickets]);

  const scale =
    density === "tight" ? 0.82 : density === "spread" ? 1.12 : 1;

  return (
    <section className="view-surface graph-view">
      <header className="view-heading">
        <div>
          <p className="eyebrow">Relationship field</p>
          <h2>Graph</h2>
          <p>{nodes.length} nodes · {nodes.reduce((count, ticket) => count + ticket.links.length, 0)} links</p>
        </div>
        <div className="graph-search">
          <Search aria-hidden="true" size={14} />
          <label className="sr-only" htmlFor="graph-search">
            Search graph
          </label>
          <input
            id="graph-search"
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find a Ticket"
            value={query}
          />
        </div>
        <label className="field-inline">
          <span>Colour by</span>
          <select
            onChange={(event) => setColorMode(event.target.value as ColorMode)}
            value={colorMode}
          >
            <option value="status">Status</option>
            <option value="epic">Epic</option>
            <option value="priority">Priority</option>
            <option value="tag">First tag</option>
          </select>
        </label>
        <label className="field-inline">
          <span>Density</span>
          <select
            onChange={(event) => setDensity(event.target.value as Density)}
            value={density}
          >
            <option value="tight">Tight</option>
            <option value="balanced">Balanced</option>
            <option value="spread">Spread</option>
          </select>
        </label>
      </header>

      <div className="graph-shell">
        <aside className="graph-controls">
          <fieldset>
            <legend>Overlays</legend>
            {Object.entries(overlays).map(([key, enabled]) => (
              <label key={key}>
                <input
                  checked={enabled}
                  onChange={(event) =>
                    setOverlays((current) => ({
                      ...current,
                      [key]: event.target.checked,
                    }))
                  }
                  type="checkbox"
                />
                {key}
              </label>
            ))}
          </fieldset>
          <label>
            Labels
            <select
              onChange={(event) => setLabelMode(event.target.value as LabelMode)}
              value={labelMode}
            >
              <option value="auto">Automatic</option>
              <option value="all">Always show</option>
              <option value="off">Hide</option>
            </select>
          </label>
          <label>
            Focus depth
            <input
              max="4"
              min="1"
              onChange={(event) => setFocusDepth(Number(event.target.value))}
              type="range"
              value={focusDepth}
            />
            <span>{focusDepth}</span>
          </label>
          <label>
            <input
              checked={hideOrphans}
              onChange={(event) => setHideOrphans(event.target.checked)}
              type="checkbox"
            />
            Hide orphans
          </label>
          <button
            onClick={() => {
              setFitTick((value) => value + 1);
              setFocusedId(null);
            }}
            type="button"
          >
            <LocateFixed aria-hidden="true" size={15} />
            Fit to view
          </button>
          <button
            disabled={!focusedId}
            onClick={() => setFocusedId(null)}
            title={focusedId ? "Clear graph focus" : "Select a node first"}
            type="button"
          >
            <Focus aria-hidden="true" size={15} />
            Clear focus
          </button>
          <button
            disabled={!pinned.size}
            onClick={() => setPinned(new Set())}
            title={pinned.size ? "Reset pinned nodes" : "No nodes are pinned"}
            type="button"
          >
            <PinOff aria-hidden="true" size={15} />
            Reset pins
          </button>
        </aside>

        <div
          aria-label="Ticket relationship graph"
          className="graph-canvas"
          data-fit={fitTick}
          role="application"
        >
          {overlays.links ? (
            <svg aria-hidden="true" className="graph-links" viewBox="0 0 100 100">
              {nodes.flatMap((ticket, sourceIndex) =>
                ticket.links.map((link) => {
                  const targetIndex = nodes.findIndex(
                    (candidate) => candidate.id === link.targetId,
                  );
                  if (targetIndex < 0) return null;
                  const source = positions[sourceIndex % positions.length] ?? [50, 50];
                  const target = positions[targetIndex % positions.length] ?? [50, 50];
                  return (
                    <line
                      className={`graph-link graph-link--${link.type}`}
                      key={`${ticket.id}-${link.targetId}-${link.type}`}
                      x1={source[0]}
                      x2={target[0]}
                      y1={source[1]}
                      y2={target[1]}
                    />
                  );
                }),
              )}
            </svg>
          ) : null}
          {nodes.map((ticket, index) => {
            const position = positions[index % positions.length] ?? [50, 50];
            const focused = focusedId === ticket.id;
            return (
              <div
                className={`graph-node-wrap${focused ? " is-focused" : ""}${pinned.has(ticket.id) ? " is-pinned" : ""}`}
                key={ticket.id}
                style={{
                  left: `${50 + (position[0] - 50) * scale}%`,
                  top: `${50 + (position[1] - 50) * scale}%`,
                }}
              >
                <button
                  aria-label={`Focus ${ticket.title}`}
                  className="graph-node"
                  onClick={() => setFocusedId(ticket.id)}
                  onDoubleClick={() => onOpen(ticket)}
                  style={{ "--node-color": nodeColor(ticket, colorMode, snapshot) } as React.CSSProperties}
                  type="button"
                >
                  <Network aria-hidden="true" size={18} />
                  {labelMode !== "off" ? (
                    <span className={labelMode === "auto" ? "auto-label" : ""}>
                      {ticket.title}
                    </span>
                  ) : null}
                  {overlays.subtasks && ticket.subtasks.length ? (
                    <small>{ticket.subtasks.length} subtasks</small>
                  ) : null}
                  {overlays.tags && ticket.tags[0] ? <small>#{ticket.tags[0]}</small> : null}
                  {overlays.assignee ? (
                    <small>
                      {snapshot.members.find(
                        (member) => member.id === ticket.assigneeId,
                      )?.name ?? "Unassigned"}
                    </small>
                  ) : null}
                </button>
                <button
                  aria-label={`${pinned.has(ticket.id) ? "Unpin" : "Pin"} ${ticket.title}`}
                  className="pin-node"
                  onClick={() =>
                    setPinned((current) => {
                      const next = new Set(current);
                      if (next.has(ticket.id)) next.delete(ticket.id);
                      else next.add(ticket.id);
                      return next;
                    })
                  }
                  type="button"
                >
                  <Pin aria-hidden="true" size={12} />
                </button>
                {focused ? (
                  <button
                    className="open-graph-ticket"
                    onClick={() => onOpen(ticket)}
                    type="button"
                  >
                    Open ticket
                  </button>
                ) : null}
              </div>
            );
          })}
          {!nodes.length ? (
            <div className="empty-state">
              <Network aria-hidden="true" size={32} />
              <strong>No relationships to show</strong>
              <p>Clear graph filters or link Tickets from their details.</p>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
