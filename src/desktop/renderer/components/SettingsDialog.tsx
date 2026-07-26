import {
  Accessibility,
  Bell,
  Bot,
  Cloud,
  Columns3,
  Download,
  Eye,
  FileSliders,
  FolderCog,
  Globe2,
  Keyboard,
  Laptop,
  LifeBuoy,
  MonitorCog,
  Palette,
  Plus,
  RefreshCw,
  Smartphone,
  Trash2,
  UserRound,
} from "lucide-react";
import { useEffect, useState } from "react";

import { Dialog } from "./Dialog";
import { BrandIcon } from "./BrandIcon";
import type {
  CustomField,
  ProjectIntent,
  ProjectSettings,
  ProjectSnapshot,
  RendererClient,
  ViewId,
} from "../types";
import { createRequestId } from "../types";

type SettingsSection =
  | "display"
  | "views"
  | "fields"
  | "profiles"
  | "agents"
  | "machines"
  | "sync"
  | "notifications"
  | "widgets"
  | "shortcuts"
  | "language"
  | "export"
  | "support"
  | "project";

const sections: Array<{
  id: SettingsSection;
  label: string;
  icon: typeof Palette;
}> = [
  { id: "display", label: "Display", icon: Palette },
  { id: "views", label: "Views", icon: Columns3 },
  { id: "fields", label: "Fields", icon: FileSliders },
  { id: "profiles", label: "Profiles", icon: UserRound },
  { id: "agents", label: "Agents", icon: Bot },
  { id: "machines", label: "Machines", icon: Laptop },
  { id: "sync", label: "Project sync", icon: Cloud },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "widgets", label: "Widgets", icon: Smartphone },
  { id: "shortcuts", label: "Shortcuts", icon: Keyboard },
  { id: "language", label: "Language", icon: Globe2 },
  { id: "export", label: "Export", icon: Download },
  { id: "support", label: "Support", icon: LifeBuoy },
  { id: "project", label: "Project", icon: FolderCog },
];

interface SettingsDialogProps {
  client: RendererClient;
  snapshot: ProjectSnapshot;
  initialSection?: SettingsSection;
  onClose: () => void;
  onIntent: (intent: ProjectIntent) => void;
  onSettings: (patch: Partial<ProjectSettings>) => void;
  onOpenExport: () => void;
}

function SettingsSectionHeading({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <header className="settings-section-heading">
      <p className="eyebrow">{eyebrow}</p>
      <h3>{title}</h3>
      <p>{children}</p>
    </header>
  );
}

export function SettingsDialog({
  client,
  snapshot,
  initialSection = "display",
  onClose,
  onIntent,
  onSettings,
  onOpenExport,
}: SettingsDialogProps) {
  const [section, setSection] = useState<SettingsSection>(initialSection);
  const [fieldName, setFieldName] = useState("");
  const [fieldType, setFieldType] = useState<CustomField["type"]>("text");
  const [profileName, setProfileName] = useState("");
  const [widgetSupport, setWidgetSupport] = useState({
    supported: false,
    reason: "Checking local capability…",
  });
  const [shortcutAction, setShortcutAction] = useState<string | null>(null);
  const [shortcutValue, setShortcutValue] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void client.system.widgetSupport().then((result) => {
      if (alive) setWidgetSupport(result);
    });
    return () => {
      alive = false;
    };
  }, [client]);

  const applySettings = (patch: Partial<ProjectSettings>): void => {
    if (patch.theme) {
      document.documentElement.dataset["theme"] =
        patch.theme === "system" ? "dark" : patch.theme;
    }
    if (patch.locale) document.documentElement.lang = patch.locale;
    if (patch.accent) document.documentElement.dataset["accent"] = patch.accent;
    if (patch.density)
      document.documentElement.dataset["density"] = patch.density;
    if (typeof patch.highContrast === "boolean")
      document.documentElement.dataset["contrast"] = patch.highContrast
        ? "high"
        : "normal";
    if (typeof patch.reduceMotion === "boolean")
      document.documentElement.dataset["motion"] = patch.reduceMotion
        ? "reduced"
        : "full";
    onSettings(patch);
  };

  return (
    <Dialog
      className="settings-dialog"
      description="Project and device preferences are explicit, portable where appropriate, and secure by default."
      onClose={onClose}
      title="Settings"
    >
      <div className="settings-layout">
        <div className="settings-nav" role="tablist" aria-label="Settings sections">
          {sections.map(({ id, label, icon: Icon }) => (
            <button
              aria-controls={`settings-panel-${id}`}
              aria-selected={section === id}
              id={`settings-tab-${id}`}
              key={id}
              onClick={() => setSection(id)}
              role="tab"
              type="button"
            >
              <Icon aria-hidden="true" size={16} />
              {label}
            </button>
          ))}
        </div>

        <div
          className="settings-panel"
          id={`settings-panel-${section}`}
          role="tabpanel"
        >
          {section === "display" ? (
            <>
              <SettingsSectionHeading eyebrow="Look and feel" title="Display">
                A calm, editorial workspace with accessible contrast and motion
                controls.
              </SettingsSectionHeading>
              <section className="settings-card">
                <h4>Theme</h4>
                <div className="theme-grid">
                  {(["dark", "light", "system"] as const).map((theme) => (
                    <label className={`theme-choice theme-choice--${theme}`} key={theme}>
                      <input
                        aria-label={theme[0]?.toUpperCase() + theme.slice(1)}
                        checked={snapshot.settings.theme === theme}
                        name="theme"
                        onChange={() => applySettings({ theme })}
                        type="radio"
                      />
                      <span className="theme-preview">
                        <span />
                        <span />
                        <span />
                      </span>
                      <strong>{theme[0]?.toUpperCase() + theme.slice(1)}</strong>
                    </label>
                  ))}
                </div>
              </section>
              <section className="settings-card">
                <h4>Signal colour</h4>
                <div className="accent-grid">
                  {(["coral", "mint", "violet", "amber"] as const).map(
                    (accent) => (
                      <label className={`accent-choice accent-choice--${accent}`} key={accent}>
                        <input
                          checked={snapshot.settings.accent === accent}
                          name="accent"
                          onChange={() => applySettings({ accent })}
                          type="radio"
                        />
                        <span />
                        {accent}
                      </label>
                    ),
                  )}
                </div>
              </section>
              <section className="settings-card settings-grid-two">
                <label>
                  Display density
                  <select
                    onChange={(event) =>
                      applySettings({
                        density: event.target.value as ProjectSettings["density"],
                      })
                    }
                    value={snapshot.settings.density}
                  >
                    <option value="compact">Compact</option>
                    <option value="comfortable">Comfortable</option>
                    <option value="spacious">Spacious</option>
                  </select>
                </label>
                <label>
                  Body font
                  <select
                    onChange={(event) =>
                      applySettings({
                        bodyFont: event.target.value as ProjectSettings["bodyFont"],
                      })
                    }
                    value={snapshot.settings.bodyFont}
                  >
                    <option value="sans">Sans serif</option>
                    <option value="serif">Serif</option>
                    <option value="mono">Monospace</option>
                  </select>
                </label>
                <label className="toggle-row">
                  <span>
                    <strong>High contrast</strong>
                    <small>Strengthen borders, text, and focus rings</small>
                  </span>
                  <input
                    checked={snapshot.settings.highContrast}
                    onChange={(event) =>
                      applySettings({ highContrast: event.target.checked })
                    }
                    type="checkbox"
                  />
                </label>
                <label className="toggle-row">
                  <span>
                    <strong>Reduced motion</strong>
                    <small>Remove nonessential transitions</small>
                  </span>
                  <input
                    checked={snapshot.settings.reduceMotion}
                    onChange={(event) =>
                      applySettings({ reduceMotion: event.target.checked })
                    }
                    type="checkbox"
                  />
                </label>
                <label className="toggle-row">
                  <span>
                    <strong>Attachment previews</strong>
                    <small>Show safe local thumbnails on Ticket cards</small>
                  </span>
                  <input
                    checked={snapshot.settings.attachmentPreviews}
                    onChange={(event) =>
                      applySettings({
                        attachmentPreviews: event.target.checked,
                      })
                    }
                    type="checkbox"
                  />
                </label>
                <label className="toggle-row">
                  <span>
                    <strong>Completion celebration</strong>
                    <small>Respect reduced motion automatically</small>
                  </span>
                  <input
                    checked={snapshot.settings.confetti}
                    disabled={snapshot.settings.reduceMotion}
                    onChange={(event) =>
                      applySettings({ confetti: event.target.checked })
                    }
                    type="checkbox"
                  />
                </label>
              </section>
              <section className="settings-card">
                <h4>Project identity</h4>
                <div className="asset-control">
                  <BrandIcon decorative large />
                  <div>
                    <strong>Open Kanban original mark</strong>
                    <p>Warm signal over midnight, mint, and periwinkle.</p>
                  </div>
                  <button
                    disabled
                    title="Custom logo selection requires a dialog-minted asset grant in the packaged desktop app."
                    type="button"
                  >
                    Choose custom logo
                  </button>
                </div>
              </section>
            </>
          ) : null}

          {section === "views" ? (
            <>
              <SettingsSectionHeading eyebrow="Trusted catalogue" title="Views">
                Choose which built-in views appear and where a Project opens.
              </SettingsSectionHeading>
              <section className="settings-card">
                <label>
                  Default view
                  <select
                    onChange={(event) =>
                      applySettings({ defaultView: event.target.value as ViewId })
                    }
                    value={snapshot.settings.defaultView}
                  >
                    {snapshot.settings.enabledViews.map((view) => (
                      <option key={view} value={view}>
                        {view}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="view-toggle-list">
                  {(
                    [
                      "board",
                      "list",
                      "calendar",
                      "notes",
                      "gantt",
                      "team",
                      "graph",
                    ] as ViewId[]
                  ).map((view) => (
                    <label className="toggle-row" key={view}>
                      <span>
                        <strong>{view[0]?.toUpperCase() + view.slice(1)}</strong>
                        <small>Built-in, read-only projection</small>
                      </span>
                      <input
                        checked={snapshot.settings.enabledViews.includes(view)}
                        disabled={
                          snapshot.settings.enabledViews.length === 1 &&
                          snapshot.settings.enabledViews.includes(view)
                        }
                        onChange={(event) => {
                          const next = event.target.checked
                            ? [...snapshot.settings.enabledViews, view]
                            : snapshot.settings.enabledViews.filter(
                                (item) => item !== view,
                              );
                          applySettings({
                            enabledViews: next,
                            defaultView: next.includes(snapshot.settings.defaultView)
                              ? snapshot.settings.defaultView
                              : (next[0] ?? "board"),
                          });
                        }}
                        type="checkbox"
                      />
                    </label>
                  ))}
                </div>
              </section>
              <section className="settings-card settings-grid-two">
                <label>
                  Notes grouping
                  <select
                    onChange={(event) =>
                      applySettings({
                        notesGrouping: event.target
                          .value as ProjectSettings["notesGrouping"],
                      })
                    }
                    value={snapshot.settings.notesGrouping}
                  >
                    <option value="status">Status</option>
                    <option value="tag">First tag</option>
                    <option value="none">No grouping</option>
                  </select>
                </label>
                <label>
                  Gantt default scale
                  <select
                    onChange={(event) =>
                      applySettings({
                        ganttScale: event.target
                          .value as ProjectSettings["ganttScale"],
                      })
                    }
                    value={snapshot.settings.ganttScale}
                  >
                    <option value="day">Day</option>
                    <option value="week">Week</option>
                    <option value="month">Month</option>
                  </select>
                </label>
                <label className="toggle-row">
                  <span>
                    <strong>Show weekends</strong>
                    <small>Calendar and Gantt</small>
                  </span>
                  <input
                    checked={snapshot.settings.showWeekends}
                    onChange={(event) =>
                      applySettings({ showWeekends: event.target.checked })
                    }
                    type="checkbox"
                  />
                </label>
              </section>
              <div className="inline-info">
                <Eye aria-hidden="true" size={17} />
                Table is intentionally deferred; unknown persisted views fall back
                to Board.
              </div>
            </>
          ) : null}

          {section === "fields" ? (
            <>
              <SettingsSectionHeading eyebrow="Structured metadata" title="Fields">
                Extend Ticket frontmatter with validated, portable definitions.
              </SettingsSectionHeading>
              <section className="settings-card">
                <div className="settings-list">
                  {snapshot.fields.map((field) => (
                    <div key={field.id}>
                      <span className="field-type">{field.type}</span>
                      <span>
                        <strong>{field.name}</strong>
                        <small>
                          {field.yamlKey} · {field.showOnCard ? "shown on cards" : "detail only"}
                        </small>
                      </span>
                      <button
                        aria-label={`Delete field ${field.name}`}
                        disabled={field.builtIn}
                        onClick={() =>
                          onIntent({
                            type: "field.delete",
                            requestId: createRequestId("field-delete"),
                            fieldId: field.id,
                          })
                        }
                        title={field.builtIn ? "Built-in fields cannot be deleted." : "Delete field definition"}
                        type="button"
                      >
                        <Trash2 aria-hidden="true" size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
              <section className="settings-card">
                <h4>Add custom field</h4>
                <div className="inline-settings-form">
                  <label>
                    Name
                    <input
                      maxLength={60}
                      onChange={(event) => setFieldName(event.target.value)}
                      value={fieldName}
                    />
                  </label>
                  <label>
                    Type
                    <select
                      onChange={(event) =>
                        setFieldType(event.target.value as CustomField["type"])
                      }
                      value={fieldType}
                    >
                      <option value="text">Text</option>
                      <option value="number">Number</option>
                      <option value="date">Date</option>
                      <option value="dropdown">Dropdown</option>
                      <option value="tag">Tag</option>
                    </select>
                  </label>
                  <button
                    className="primary-button"
                    disabled={
                      !fieldName.trim() ||
                      snapshot.fields.some(
                        (field) =>
                          field.name.toLocaleLowerCase() ===
                          fieldName.trim().toLocaleLowerCase(),
                      )
                    }
                    onClick={() => {
                      const name = fieldName.trim();
                      onIntent({
                        type: "field.create",
                        requestId: createRequestId("field-create"),
                        field: {
                          name,
                          yamlKey: name
                            .toLocaleLowerCase()
                            .replaceAll(/[^a-z0-9]+/gu, "_")
                            .replaceAll(/^_+|_+$/gu, ""),
                          type: fieldType,
                          visible: true,
                          showOnCard: false,
                          options: [],
                        },
                      });
                      setFieldName("");
                    }}
                    type="button"
                  >
                    <Plus aria-hidden="true" size={14} />
                    Add field
                  </button>
                </div>
              </section>
            </>
          ) : null}

          {section === "profiles" ? (
            <>
              <SettingsSectionHeading eyebrow="Device-local identity" title="Profiles">
                Display profiles can be linked to Project Members without becoming
                an authentication boundary.
              </SettingsSectionHeading>
              <section className="settings-card">
                <div className="profile-grid">
                  {snapshot.profiles.map((profile) => (
                    <article key={profile.id}>
                      <span className="member-avatar member-avatar--large">
                        {profile.initials}
                      </span>
                      <strong>{profile.name}</strong>
                      <small>
                        {profile.linkedMemberId
                          ? `Linked to ${snapshot.members.find((member) => member.id === profile.linkedMemberId)?.name ?? "Member"}`
                          : "Not linked"}
                      </small>
                    </article>
                  ))}
                </div>
                <div className="inline-settings-form">
                  <label>
                    Display name
                    <input
                      onChange={(event) => setProfileName(event.target.value)}
                      value={profileName}
                    />
                  </label>
                  <button
                    className="primary-button"
                    disabled={!profileName.trim()}
                    onClick={() => {
                      onIntent({
                        type: "profile.create",
                        requestId: createRequestId("profile-create"),
                        name: profileName.trim(),
                      });
                      setProfileName("");
                    }}
                    type="button"
                  >
                    Create profile
                  </button>
                </div>
              </section>
            </>
          ) : null}

          {section === "agents" ? (
            <>
              <SettingsSectionHeading eyebrow="Explicit runtimes" title="Agents">
                Detection uses trusted runtime adapters. Project data never supplies
                an executable or shell command.
              </SettingsSectionHeading>
              <section className="settings-card">
                <div className="settings-card-heading">
                  <h4>Runtime detection</h4>
                  <button
                    onClick={() => {
                      onIntent({
                        type: "runtime.detect",
                        requestId: createRequestId("runtime-detect"),
                      });
                      setStatusMessage("Runtime detection refreshed");
                    }}
                    type="button"
                  >
                    <RefreshCw aria-hidden="true" size={14} />
                    Detect again
                  </button>
                </div>
                <div className="runtime-list">
                  {snapshot.runtimes.map((runtime) => (
                    <article key={runtime.id}>
                      <Bot aria-hidden="true" size={18} />
                      <span>
                        <strong>{runtime.name}</strong>
                        <small>
                          {runtime.version ?? "No version"} · {runtime.status}
                        </small>
                      </span>
                      {runtime.recommended ? <span className="status-chip">Recommended</span> : null}
                    </article>
                  ))}
                </div>
              </section>
              <div className="inline-warning">
                <strong>Opening a Project never starts an agent</strong>
                <span>Every Session launch requires an explicit operator action.</span>
              </div>
            </>
          ) : null}

          {section === "machines" ? (
            <>
              <SettingsSectionHeading eyebrow="Coordination" title="Machines">
                Heartbeats and Leases make concurrent access visible without changing
                canonical Project truth.
              </SettingsSectionHeading>
              <section className="settings-card">
                <div className="machine-table" role="table" aria-label="Project machines">
                  {snapshot.machines.map((machine) => (
                    <div key={machine.id} role="row">
                      <Laptop aria-hidden="true" size={17} />
                      <span role="cell">
                        <strong>{machine.name}</strong>
                        <small>{machine.thisDevice ? "This device" : `Last seen ${machine.lastSeenAt.slice(0, 16)}`}</small>
                      </span>
                      <span role="cell">{machine.leaseCount} Leases</span>
                      <button
                        disabled={!machine.leaseCount || machine.thisDevice}
                        onClick={() =>
                          onIntent({
                            type: "lease.forceRelease",
                            requestId: createRequestId("lease-release"),
                            machineId: machine.id,
                          })
                        }
                        title={
                          machine.thisDevice
                            ? "This device releases its own Leases through normal operations."
                            : machine.leaseCount
                              ? "Force release after confirming the other device is inactive."
                              : "No Leases to release."
                        }
                        type="button"
                      >
                        Force release
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            </>
          ) : null}

          {section === "sync" ? (
            <>
              <SettingsSectionHeading eyebrow="Provider guidance" title="Project sync">
                Open Kanban detects folder characteristics; it does not replace your
                cloud provider.
              </SettingsSectionHeading>
              <section className="settings-card sync-status">
                <Cloud aria-hidden="true" size={28} />
                <div>
                  <p className="eyebrow">Detected provider</p>
                  <h4>{snapshot.project.cloudProvider.replace("-", " ")}</h4>
                  <p>Local files are available. Canonical writes remain atomic.</p>
                </div>
                <span className="status-chip status-chip--success">Ready</span>
              </section>
              <section className="settings-card">
                <h4>Sync rules</h4>
                <ul className="check-list">
                  <li>Machine-local Sessions and transcripts excluded</li>
                  <li>Temporary transaction files ignored</li>
                  <li>Canonical Ticket and Board files included</li>
                </ul>
                <div className="button-row">
                  <button
                    onClick={() =>
                      onIntent({
                        type: "sync.refresh",
                        requestId: createRequestId("sync-refresh"),
                      })
                    }
                    type="button"
                  >
                    <RefreshCw aria-hidden="true" size={14} />
                    Refresh detection
                  </button>
                  <button
                    className="primary-button"
                    onClick={() =>
                      onIntent({
                        type: "sync.apply",
                        requestId: createRequestId("sync-apply"),
                      })
                    }
                    type="button"
                  >
                    Apply safe rules
                  </button>
                </div>
              </section>
            </>
          ) : null}

          {section === "notifications" ? (
            <>
              <SettingsSectionHeading eyebrow="Relevant, not noisy" title="Notifications">
                Choose which local activity deserves your attention.
              </SettingsSectionHeading>
              <section className="settings-card">
                <label className="toggle-row">
                  <span>
                    <strong>In-app notifications</strong>
                    <small>Master switch for the local notification feed</small>
                  </span>
                  <input
                    checked={snapshot.settings.notificationsEnabled}
                    onChange={(event) =>
                      applySettings({
                        notificationsEnabled: event.target.checked,
                      })
                    }
                    type="checkbox"
                  />
                </label>
                <label className="toggle-row">
                  <span>
                    <strong>Only work assigned to me</strong>
                    <small>Use the active display profile mapping</small>
                  </span>
                  <input
                    checked={snapshot.settings.onlyAssignedNotifications}
                    onChange={(event) =>
                      applySettings({
                        onlyAssignedNotifications: event.target.checked,
                      })
                    }
                    type="checkbox"
                  />
                </label>
                <label className="toggle-row">
                  <span>
                    <strong>Operating system banners</strong>
                    <small>Activity can appear outside the app</small>
                  </span>
                  <input
                    checked={snapshot.settings.osNotificationBanners}
                    onChange={(event) =>
                      applySettings({
                        osNotificationBanners: event.target.checked,
                      })
                    }
                    type="checkbox"
                  />
                </label>
              </section>
              <section className="settings-card settings-grid-two">
                <label>
                  Due-date lead time
                  <select
                    onChange={(event) =>
                      applySettings({
                        dueLeadTime: event.target
                          .value as ProjectSettings["dueLeadTime"],
                      })
                    }
                    value={snapshot.settings.dueLeadTime}
                  >
                    <option value="none">None</option>
                    <option value="15m">15 minutes</option>
                    <option value="1h">1 hour</option>
                    <option value="4h">4 hours</option>
                    <option value="1d">1 day</option>
                    <option value="2d">2 days</option>
                  </select>
                </label>
                <label>
                  On-day time
                  <input
                    onChange={(event) =>
                      applySettings({ dueTime: event.target.value })
                    }
                    type="time"
                    value={snapshot.settings.dueTime}
                  />
                </label>
              </section>
            </>
          ) : null}

          {section === "widgets" ? (
            <>
              <SettingsSectionHeading eyebrow="Platform capability" title="Widgets">
                A fail-closed macOS companion for a compact view of current work.
              </SettingsSectionHeading>
              <section className="settings-card widget-status">
                <Smartphone aria-hidden="true" size={30} />
                <div>
                  <h4>{widgetSupport.supported ? "Widget available" : "Widget unavailable"}</h4>
                  <p>
                    {widgetSupport.supported
                      ? widgetSupport.reason
                      : "Widgets require verified macOS packaged builds with the Open Kanban extension and App Group entitlement."}
                  </p>
                </div>
              </section>
              <section className="settings-card">
                <label className="toggle-row">
                  <span>
                    <strong>Enable widget</strong>
                    <small>Never polls the filesystem on unsupported hosts</small>
                  </span>
                  <input
                    checked={snapshot.settings.widgetEnabled}
                    disabled={!widgetSupport.supported}
                    onChange={(event) =>
                      applySettings({ widgetEnabled: event.target.checked })
                    }
                    type="checkbox"
                  />
                </label>
                <label>
                  Maximum Tickets per Column
                  <input
                    disabled={!widgetSupport.supported}
                    max="20"
                    min="1"
                    onChange={(event) =>
                      applySettings({
                        widgetMaxTickets: Number(event.target.value),
                      })
                    }
                    type="number"
                    value={snapshot.settings.widgetMaxTickets}
                  />
                </label>
                <button
                  disabled={!widgetSupport.supported || !snapshot.settings.widgetEnabled}
                  onClick={() =>
                    onIntent({
                      type: "widget.sync",
                      requestId: createRequestId("widget-sync"),
                    })
                  }
                  title={
                    widgetSupport.supported
                      ? "Sync validated Ticket data now"
                      : "Unavailable outside a verified macOS package"
                  }
                  type="button"
                >
                  Sync now
                </button>
              </section>
            </>
          ) : null}

          {section === "shortcuts" ? (
            <>
              <SettingsSectionHeading eyebrow="Keyboard first" title="Shortcuts">
                Rebind app commands while preserving operating-system reserved
                combinations.
              </SettingsSectionHeading>
              <section className="settings-card shortcut-list">
                {Object.entries(snapshot.settings.shortcuts).map(([action, binding]) => (
                  <div key={action}>
                    <span>
                      <strong>{action.replaceAll(/([A-Z])/gu, " $1")}</strong>
                      <small>Global</small>
                    </span>
                    {shortcutAction === action ? (
                      <form
                        onSubmit={(event) => {
                          event.preventDefault();
                          if (!shortcutValue.trim()) return;
                          applySettings({
                            shortcuts: {
                              ...snapshot.settings.shortcuts,
                              [action]: shortcutValue.trim(),
                            },
                          });
                          setShortcutAction(null);
                          setShortcutValue("");
                        }}
                      >
                        <label className="sr-only" htmlFor={`shortcut-${action}`}>
                          New shortcut for {action}
                        </label>
                        <input
                          // eslint-disable-next-line jsx-a11y/no-autofocus -- focus inline rename field
                          autoFocus
                          id={`shortcut-${action}`}
                          onChange={(event) => setShortcutValue(event.target.value)}
                          placeholder="Mod+…"
                          value={shortcutValue}
                        />
                        <button type="submit">Save</button>
                        <button onClick={() => setShortcutAction(null)} type="button">
                          Cancel
                        </button>
                      </form>
                    ) : (
                      <button
                        onClick={() => {
                          setShortcutAction(action);
                          setShortcutValue(binding);
                        }}
                        type="button"
                      >
                        <kbd>{binding}</kbd>
                      </button>
                    )}
                  </div>
                ))}
                <button
                  className="text-button"
                  onClick={() =>
                    applySettings({
                      shortcuts: {
                        search: "Mod+K",
                        settings: "Mod+,",
                        newTicket: "Mod+Shift+N",
                        zen: "Mod+Shift+M",
                      },
                    })
                  }
                  type="button"
                >
                  Reset all shortcuts
                </button>
              </section>
            </>
          ) : null}

          {section === "language" ? (
            <>
              <SettingsSectionHeading eyebrow="Independent catalogue" title="Language">
                English variants are complete; additional independent translations
                can fall back safely.
              </SettingsSectionHeading>
              <section className="settings-card">
                <label>
                  Language
                  <select
                    onChange={(event) =>
                      applySettings({
                        locale: event.target.value as ProjectSettings["locale"],
                      })
                    }
                    value={snapshot.settings.locale}
                  >
                    <option value="en-US">English (United States)</option>
                    <option value="en-GB">English (United Kingdom)</option>
                  </select>
                </label>
                <div className="locale-preview">
                  <Globe2 aria-hidden="true" size={22} />
                  <span>
                    <strong>
                      {snapshot.settings.locale === "en-GB"
                        ? "Colour, cancelled, centre"
                        : "Color, canceled, center"}
                    </strong>
                    <small>
                      Native menus update after the Project preference is saved.
                    </small>
                  </span>
                </div>
              </section>
            </>
          ) : null}

          {section === "export" ? (
            <>
              <SettingsSectionHeading eyebrow="Portable by design" title="Export">
                Create deterministic Markdown, Obsidian, JSON, and CSV artifacts.
              </SettingsSectionHeading>
              <section className="settings-card export-settings-card">
                <Download aria-hidden="true" size={32} />
                <div>
                  <h4>Project-wide export</h4>
                  <p>
                    Choose scope, content, and destination. Archive paths are
                    validated and published atomically.
                  </p>
                </div>
                <button
                  className="primary-button"
                  onClick={() => {
                    onOpenExport();
                    onClose();
                  }}
                  type="button"
                >
                  Configure export
                </button>
              </section>
              <div className="inline-info">
                <Download aria-hidden="true" size={17} />
                JSON snapshots are direct files. Markdown and Obsidian bundles use
                the compatibility-locked ZIP layouts.
              </div>
            </>
          ) : null}

          {section === "support" ? (
            <>
              <SettingsSectionHeading eyebrow="Open project" title="Support">
                The application ships its own documentation and security process;
                no vendor review funnel is included.
              </SettingsSectionHeading>
              <section className="settings-card support-grid">
                <article>
                  <LifeBuoy aria-hidden="true" size={22} />
                  <h4>Using Open Kanban</h4>
                  <p>Local-first Projects, Markdown Tickets, and explicit Sessions.</p>
                  <button
                    disabled
                    title="Bundled documentation reveal is available in the packaged desktop application."
                    type="button"
                  >
                    Open bundled guide
                  </button>
                </article>
                <article>
                  <Accessibility aria-hidden="true" size={22} />
                  <h4>Accessibility</h4>
                  <p>Keyboard alternatives, focus visibility, contrast, and motion.</p>
                  <button
                    onClick={() => setSection("display")}
                    type="button"
                  >
                    Accessibility settings
                  </button>
                </article>
                <article>
                  <MonitorCog aria-hidden="true" size={22} />
                  <h4>Security</h4>
                  <p>Safe diagnostics use correlation IDs and never include secrets.</p>
                  <button
                    disabled
                    title="Security contact will be enabled when the release origin is configured."
                    type="button"
                  >
                    Contact security
                  </button>
                </article>
              </section>
              <div className="inline-warning">
                <strong>No app-store review prompt</strong>
                <span>Open Kanban does not ship the upstream vendor funnel.</span>
              </div>
            </>
          ) : null}

          {section === "project" ? (
            <>
              <SettingsSectionHeading eyebrow="Canonical preferences" title="Project">
                Inspect Project identity and behavior without exposing its absolute
                path to the renderer.
              </SettingsSectionHeading>
              <section className="settings-card project-identity-card">
                <BrandIcon decorative large />
                <div>
                  <h4>{snapshot.project.name}</h4>
                  <p>{snapshot.project.id}</p>
                  <span className="status-chip">
                    {snapshot.project.isQuickStart ? "Quick start" : "Portable Project"}
                  </span>
                </div>
              </section>
              <section className="settings-card settings-grid-two">
                <label>
                  Default view
                  <select
                    onChange={(event) =>
                      applySettings({ defaultView: event.target.value as ViewId })
                    }
                    value={snapshot.settings.defaultView}
                  >
                    {snapshot.settings.enabledViews.map((view) => (
                      <option key={view} value={view}>
                        {view}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="history-contract">
                  <strong>Undo history</strong>
                  <span>50 Project actions · 100 editor groups · 500 ms grouping</span>
                </div>
              </section>
              <section className="settings-card">
                <h4>Maintenance</h4>
                <div className="button-row">
                  <button
                    onClick={() =>
                      onIntent({
                        type: "project.reload",
                        requestId: createRequestId("project-reload"),
                      })
                    }
                    type="button"
                  >
                    <RefreshCw aria-hidden="true" size={14} />
                    Reload project
                  </button>
                  <button
                    disabled
                    title="Trash management is enabled when the Project contains deleted Tickets."
                    type="button"
                  >
                    Review trash
                  </button>
                </div>
              </section>
            </>
          ) : null}

          {statusMessage ? (
            <div aria-live="polite" className="settings-status" role="status">
              {statusMessage}
            </div>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}
