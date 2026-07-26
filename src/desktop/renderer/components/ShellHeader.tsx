import {
  Bell,
  ChevronsUpDown,
  Command,
  Maximize2,
  Minus,
  Moon,
  PanelBottom,
  Plus,
  Search,
  Settings,
  Sun,
  X,
} from "lucide-react";

import type { ProjectSnapshot, ViewId } from "../types";
import { BrandIcon } from "./BrandIcon";

const viewLabels: Record<ViewId, string> = {
  board: "Board",
  list: "List",
  calendar: "Calendar",
  notes: "Notes",
  gantt: "Gantt",
  team: "Team",
  graph: "Graph",
};

interface ShellHeaderProps {
  snapshot: ProjectSnapshot;
  activeView: ViewId;
  selectionMode: boolean;
  onView: (view: ViewId) => void;
  onSearch: () => void;
  onCreateTicket: () => void;
  onToggleSelection: () => void;
  onNotifications: () => void;
  onSessions: () => void;
  onSettings: () => void;
  onProjects: () => void;
  onToggleTheme: () => void;
  onWindow: (action: "minimize" | "toggle-maximize" | "close") => void;
}

export function ShellHeader({
  snapshot,
  activeView,
  selectionMode,
  onView,
  onSearch,
  onCreateTicket,
  onToggleSelection,
  onNotifications,
  onSessions,
  onSettings,
  onProjects,
  onToggleTheme,
  onWindow,
}: ShellHeaderProps) {
  const unread = snapshot.notifications.filter((item) => !item.read).length;
  return (
    <header className="shell-header">
      <div className="titlebar">
        <button
          aria-label="Return to projects"
          className="project-switcher"
          onClick={onProjects}
          type="button"
        >
          <BrandIcon decorative />
          <span>
            <small>Open Kanban</small>
            <strong>{snapshot.project.name}</strong>
          </span>
          <ChevronsUpDown aria-hidden="true" size={14} />
        </button>

        <div className="titlebar-drag-region" aria-hidden="true" />

        <div className="window-controls" aria-label="Window controls">
          <button
            aria-label="Minimize window"
            onClick={() => onWindow("minimize")}
            type="button"
          >
            <Minus aria-hidden="true" size={15} />
          </button>
          <button
            aria-label="Maximize window"
            onClick={() => onWindow("toggle-maximize")}
            type="button"
          >
            <Maximize2 aria-hidden="true" size={13} />
          </button>
          <button
            aria-label="Close window"
            onClick={() => onWindow("close")}
            type="button"
          >
            <X aria-hidden="true" size={15} />
          </button>
        </div>
      </div>

      <div className="shell-toolbar">
        <div className="project-heading">
          <p className="eyebrow">
            {snapshot.project.isQuickStart ? "Quick start" : "Project"}
          </p>
          <h1>{snapshot.project.name}</h1>
        </div>

        <nav aria-label="Project views" className="view-navigation">
          {snapshot.settings.enabledViews.map((view) => (
            <button
              aria-current={activeView === view ? "page" : undefined}
              key={view}
              onClick={() => onView(view)}
              type="button"
            >
              {viewLabels[view]}
            </button>
          ))}
        </nav>

        <div className="toolbar-actions">
          <button
            aria-label="Search"
            className="search-trigger"
            onClick={onSearch}
            type="button"
          >
            <Search aria-hidden="true" size={16} />
            <span>Search</span>
            <kbd aria-hidden="true">⌘ K</kbd>
          </button>
          <button
            aria-pressed={selectionMode}
            className={selectionMode ? "is-active" : ""}
            onClick={onToggleSelection}
            title="Select multiple tickets"
            type="button"
          >
            <Command aria-hidden="true" size={17} />
            <span className="desktop-only">Selection mode</span>
          </button>
          <button onClick={onSessions} title="Terminal sessions" type="button">
            <PanelBottom aria-hidden="true" size={17} />
            <span className="desktop-only">Sessions</span>
          </button>
          <button
            aria-label="Notifications"
            className="notification-button"
            onClick={onNotifications}
            type="button"
          >
            <Bell aria-hidden="true" size={17} />
            {unread ? <span>{unread}</span> : null}
          </button>
          <button
            aria-label={
              snapshot.settings.theme === "light"
                ? "Use dark theme"
                : "Use light theme"
            }
            onClick={onToggleTheme}
            type="button"
          >
            {snapshot.settings.theme === "light" ? (
              <Moon aria-hidden="true" size={17} />
            ) : (
              <Sun aria-hidden="true" size={17} />
            )}
          </button>
          <button aria-label="Settings" onClick={onSettings} type="button">
            <Settings aria-hidden="true" size={17} />
          </button>
          <button
            className="primary-button compact-button"
            disabled={Boolean(snapshot.project.recovery)}
            onClick={onCreateTicket}
            title={
              snapshot.project.recovery
                ? "Ticket creation is unavailable in read-only recovery mode."
                : undefined
            }
            type="button"
          >
            <Plus aria-hidden="true" size={17} />
            <span>Create ticket</span>
          </button>
        </div>
      </div>
    </header>
  );
}
