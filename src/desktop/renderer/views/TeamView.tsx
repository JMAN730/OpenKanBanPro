import {
  Bot,
  Download,
  Maximize,
  Minus,
  Plus,
  RotateCcw,
  UserRound,
  UsersRound,
} from "lucide-react";
import { useMemo, useState } from "react";

import { Dialog } from "../components/Dialog";
import type { Member, ProjectSnapshot } from "../types";

interface TeamViewProps {
  snapshot: ProjectSnapshot;
  onHire: (
    member: Pick<Member, "name" | "kind" | "role" | "mandate" | "reportsTo">,
  ) => void;
  onReparent: (memberId: string, reportsTo: string | null) => void;
  onExport: (format: "png" | "svg") => void;
}

export function TeamView({
  snapshot,
  onHire,
  onReparent,
  onExport,
}: TeamViewProps) {
  const [zoom, setZoom] = useState(1);
  const [orientation, setOrientation] = useState<"vertical" | "horizontal">(
    "vertical",
  );
  const [kind, setKind] = useState<"all" | "human" | "agent">("all");
  const [selectedId, setSelectedId] = useState<string | null>(
    snapshot.members[0]?.id ?? null,
  );
  const [hiring, setHiring] = useState(false);
  const [newKind, setNewKind] = useState<Member["kind"]>("human");
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [mandate, setMandate] = useState("");
  const [reportsTo, setReportsTo] = useState("");
  const visible = useMemo(
    () =>
      snapshot.members.filter(
        (member) => kind === "all" || member.kind === kind,
      ),
    [kind, snapshot.members],
  );
  const selected = snapshot.members.find((member) => member.id === selectedId);
  const roots = visible.filter(
    (member) =>
      !member.reportsTo ||
      !visible.some((candidate) => candidate.id === member.reportsTo),
  );

  const renderMember = (member: Member, depth = 0): React.ReactNode => {
    const children = visible.filter((item) => item.reportsTo === member.id);
    return (
      <div className="org-branch" key={member.id}>
        <button
          aria-current={selectedId === member.id ? "true" : undefined}
          className={`org-member org-member--${member.kind}`}
          onClick={() => setSelectedId(member.id)}
          style={{ "--member-depth": depth } as React.CSSProperties}
          type="button"
        >
          <span className="member-avatar member-avatar--large">
            {member.initials}
          </span>
          <span>
            <strong>{member.name}</strong>
            <small>{member.role}</small>
          </span>
          {member.kind === "agent" ? (
            <Bot aria-label="Agent" size={15} />
          ) : (
            <UserRound aria-label="Human" size={15} />
          )}
        </button>
        {children.length ? (
          <div className="org-children">
            {children.map((child) => renderMember(child, depth + 1))}
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <section className="view-surface team-view">
      <header className="view-heading">
        <div>
          <p className="eyebrow">People and agents</p>
          <h2>Team</h2>
          <p>Reporting lines, mandates, skills, and active work.</p>
        </div>
        <div className="segmented-control" aria-label="Member kind">
          {(["all", "human", "agent"] as const).map((item) => (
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
        <div className="team-actions">
          <button onClick={() => onExport("png")} type="button">
            <Download aria-hidden="true" size={15} />
            PNG
          </button>
          <button onClick={() => onExport("svg")} type="button">
            <Download aria-hidden="true" size={15} />
            SVG
          </button>
          <button
            className="primary-button"
            onClick={() => setHiring(true)}
            type="button"
          >
            <Plus aria-hidden="true" size={16} />
            Hire member
          </button>
        </div>
      </header>

      <div className="team-canvas-shell">
        <div className="canvas-controls" aria-label="Team canvas controls">
          <button
            aria-label="Zoom out"
            onClick={() => setZoom((value) => Math.max(0.6, value - 0.1))}
            type="button"
          >
            <Minus aria-hidden="true" size={15} />
          </button>
          <span>{Math.round(zoom * 100)}%</span>
          <button
            aria-label="Zoom in"
            onClick={() => setZoom((value) => Math.min(1.6, value + 0.1))}
            type="button"
          >
            <Plus aria-hidden="true" size={15} />
          </button>
          <button aria-label="Fit team to view" onClick={() => setZoom(0.9)} type="button">
            <Maximize aria-hidden="true" size={15} />
          </button>
          <button
            aria-label="Reset team view"
            onClick={() => {
              setZoom(1);
              setOrientation("vertical");
            }}
            type="button"
          >
            <RotateCcw aria-hidden="true" size={15} />
          </button>
          <button
            onClick={() =>
              setOrientation((value) =>
                value === "vertical" ? "horizontal" : "vertical",
              )
            }
            type="button"
          >
            {orientation === "vertical" ? "Top-down" : "Left-right"}
          </button>
        </div>
        <div
          className={`org-canvas org-canvas--${orientation}`}
          style={{ transform: `scale(${zoom})` }}
        >
          {roots.length ? (
            roots.map((root) => renderMember(root))
          ) : (
            <div className="empty-state">
              <UsersRound aria-hidden="true" size={32} />
              <strong>No team members match</strong>
              <p>Change the kind filter or hire a new member.</p>
            </div>
          )}
        </div>

        <aside className="team-minimap" aria-label="Team minimap">
          {visible.map((member) => (
            <span
              className={`minimap-node minimap-node--${member.kind}`}
              key={member.id}
              title={member.name}
            />
          ))}
        </aside>
      </div>

      {selected ? (
        <aside className="member-detail">
          <header>
            <span className="member-avatar member-avatar--hero">
              {selected.initials}
            </span>
            <div>
              <p className="eyebrow">{selected.kind}</p>
              <h3>{selected.name}</h3>
              <p>{selected.role}</p>
            </div>
          </header>
          <section>
            <p className="eyebrow">Mandate</p>
            <p>{selected.mandate}</p>
          </section>
          <label>
            Reports to
            <select
              onChange={(event) =>
                onReparent(selected.id, event.target.value || null)
              }
              value={selected.reportsTo ?? ""}
            >
              <option value="">No manager</option>
              {snapshot.members
                .filter((member) => member.id !== selected.id)
                .map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
            </select>
          </label>
          <section>
            <p className="eyebrow">Skills</p>
            <div className="tag-row">
              {selected.skills.map((skill) => (
                <span key={skill}>{skill}</span>
              ))}
            </div>
          </section>
          <section>
            <p className="eyebrow">Assigned work</p>
            <ul className="member-ticket-list">
              {snapshot.tickets
                .filter((ticket) => ticket.assigneeId === selected.id)
                .map((ticket) => (
                  <li key={ticket.id}>
                    <span className={`priority-dot priority-dot--${ticket.priority}`} />
                    {ticket.title}
                  </li>
                ))}
            </ul>
          </section>
          <section>
            <p className="eyebrow">Recent sessions</p>
            {snapshot.sessions
              .filter((session) => session.memberId === selected.id)
              .map((session) => (
                <div className="session-summary-row" key={session.id}>
                  <span className={`status-dot status-dot--${session.state}`} />
                  <span>
                    <strong>{session.title}</strong>
                    <small>{session.state}</small>
                  </span>
                </div>
              ))}
          </section>
        </aside>
      ) : null}

      {hiring ? (
        <Dialog
          className="hire-dialog"
          description="Members are Project data. Agent runtimes still require an explicit local launch."
          onClose={() => setHiring(false)}
          title="Hire a member"
        >
          <form
            className="settings-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (!name.trim()) return;
              onHire({
                name: name.trim(),
                kind: newKind,
                role: role.trim() || (newKind === "agent" ? "Agent" : "Team member"),
                mandate: mandate.trim(),
                reportsTo: reportsTo || null,
              });
              setHiring(false);
              setName("");
              setRole("");
              setMandate("");
              setReportsTo("");
            }}
          >
            <fieldset>
              <legend>Member kind</legend>
              <label className="choice-card">
                <input
                  checked={newKind === "human"}
                  name="member-kind"
                  onChange={() => setNewKind("human")}
                  type="radio"
                />
                <UserRound aria-hidden="true" />
                <span>
                  <strong>Human</strong>
                  <small>Profile, role, bio, and reporting line</small>
                </span>
              </label>
              <label className="choice-card">
                <input
                  checked={newKind === "agent"}
                  name="member-kind"
                  onChange={() => setNewKind("agent")}
                  type="radio"
                />
                <Bot aria-hidden="true" />
                <span>
                  <strong>Agent</strong>
                  <small>Mandate plus an explicitly approved runtime binding</small>
                </span>
              </label>
            </fieldset>
            <label>
              Name
              <input onChange={(event) => setName(event.target.value)} value={name} />
            </label>
            <label>
              Role
              <input onChange={(event) => setRole(event.target.value)} value={role} />
            </label>
            <label>
              Mandate or bio
              <textarea
                onChange={(event) => setMandate(event.target.value)}
                value={mandate}
              />
            </label>
            <label>
              Reports to
              <select
                onChange={(event) => setReportsTo(event.target.value)}
                value={reportsTo}
              >
                <option value="">No manager</option>
                {snapshot.members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
              </select>
            </label>
            {newKind === "agent" ? (
              <div className="inline-info">
                <Bot aria-hidden="true" size={18} />
                <span>
                  Opening this Project will never execute the agent. Launch is a
                  separate, operator-confirmed action.
                </span>
              </div>
            ) : null}
            <footer className="dialog-footer">
              <button onClick={() => setHiring(false)} type="button">
                Cancel
              </button>
              <button className="primary-button" disabled={!name.trim()} type="submit">
                Hire member
              </button>
            </footer>
          </form>
        </Dialog>
      ) : null}
    </section>
  );
}
