import { ArrowRight, FolderOpen, Plus, Sparkles } from "lucide-react";
import { useState } from "react";

import { BrandIcon } from "./BrandIcon";
import { Dialog } from "./Dialog";
import type { BootstrapResult, SafeError } from "../types";

interface ProjectLauncherProps {
  phase: "booting" | "launcher" | "loading" | "error";
  error: SafeError | null;
  recents: BootstrapResult["recents"];
  resumableQuickStart: boolean;
  onOpen: () => void;
  onCreate: (name: string) => void;
  onQuickStart: () => void;
  onCancel: () => void;
  onRetry: () => void;
}

export function ProjectLauncher({
  phase,
  error,
  recents,
  resumableQuickStart,
  onOpen,
  onCreate,
  onQuickStart,
  onCancel,
  onRetry,
}: ProjectLauncherProps) {
  const [naming, setNaming] = useState(false);
  const [projectName, setProjectName] = useState("");

  return (
    <main className="launcher">
      <section className="launcher-brand">
        <BrandIcon decorative large />
        <p className="eyebrow">Open Kanban · Local-first</p>
        <h1>Your projects</h1>
        <p className="launcher-lede">
          Work stays portable, human-readable, and under your control.
        </p>
      </section>

      {phase === "booting" ? (
        <section aria-live="polite" className="launcher-state" role="status">
          <span className="activity-spinner" />
          <h2>Preparing your projects</h2>
          <p>Reading local application state. No project has been changed.</p>
        </section>
      ) : null}

      {phase === "loading" ? (
        <section aria-live="polite" className="launcher-state" role="status">
          <span className="activity-spinner" />
          <h2>Opening project</h2>
          <ol className="load-phases">
            <li className="is-complete">Folder approved</li>
            <li className="is-active">Reading tickets</li>
            <li>Preparing views</li>
          </ol>
          <button className="text-button" onClick={onCancel} type="button">
            Cancel load
          </button>
        </section>
      ) : null}

      {phase === "error" && error ? (
        <section className="launcher-state launcher-error" role="alert">
          <p className="status-chip status-chip--danger">{error.code.replaceAll("_", " ")}</p>
          <h2>{error.title}</h2>
          <p>{error.message}</p>
          <p className="correlation">Reference: {error.correlationId}</p>
          <div className="button-row">
            <button className="primary-button" onClick={onRetry} type="button">
              Try another folder
            </button>
            <button className="secondary-button" onClick={onOpen} type="button">
              Retry
            </button>
          </div>
        </section>
      ) : null}

      {phase === "launcher" ? (
        <>
          <section className="launcher-actions" aria-label="Project actions">
            <button
              aria-label="Create project"
              className="launcher-action"
              onClick={() => setNaming(true)}
              type="button"
            >
              <span className="launcher-action-icon">
                <Plus aria-hidden="true" />
              </span>
              <span>
                <strong>Create project</strong>
                <small>Name it, then choose a folder</small>
              </span>
              <ArrowRight aria-hidden="true" size={18} />
            </button>
            <button
              aria-label="Open project"
              className="launcher-action"
              onClick={onOpen}
              type="button"
            >
              <span className="launcher-action-icon">
                <FolderOpen aria-hidden="true" />
              </span>
              <span>
                <strong>Open project</strong>
                <small>Use an existing project folder</small>
              </span>
              <ArrowRight aria-hidden="true" size={18} />
            </button>
            <button
              aria-label="Quick start"
              className="launcher-action"
              onClick={onQuickStart}
              type="button"
            >
              <span className="launcher-action-icon">
                <Sparkles aria-hidden="true" />
              </span>
              <span>
                <strong>Quick start</strong>
                <small>Explore safely, choose a home later</small>
              </span>
              <ArrowRight aria-hidden="true" size={18} />
            </button>
          </section>

          {resumableQuickStart ? (
            <aside className="resume-card">
              <div>
                <span className="status-dot" />
                <div>
                  <strong>Quick start can be resumed</strong>
                  <p>A local draft is available from your previous session.</p>
                </div>
              </div>
              <button onClick={onQuickStart} type="button">
                Resume
              </button>
            </aside>
          ) : null}

          <section className="recent-projects">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Continue</p>
                <h2>Recent projects</h2>
              </div>
              <span>{recents.length}</span>
            </div>
            {recents.length ? (
              <ul>
                {recents.map((recent) => (
                  <li key={recent.id}>
                    <button onClick={onOpen} type="button">
                      <span className="project-monogram">
                        {recent.name.slice(0, 2).toUpperCase()}
                      </span>
                      <span>
                        <strong>{recent.name}</strong>
                        <small>{recent.locationHint}</small>
                      </span>
                      <ArrowRight aria-hidden="true" size={17} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty-copy">Projects you open will appear here.</p>
            )}
          </section>
        </>
      ) : null}

      <footer className="launcher-footer">
        <span>Files remain the source of truth</span>
        <span>Apache-2.0</span>
      </footer>

      {naming ? (
        <Dialog
          description="Choose a name. You can rename the Project later."
          onClose={() => setNaming(false)}
          title="Name your project"
        >
          <form
            className="settings-form"
            onSubmit={(event) => {
              event.preventDefault();
              const trimmed = projectName.trim();
              if (!trimmed) return;
              onCreate(trimmed);
              setNaming(false);
              setProjectName("");
            }}
          >
            <label>
              Project name
              <input
                aria-label="Project name"
                // eslint-disable-next-line jsx-a11y/no-autofocus -- focus name field in create dialog
                autoFocus
                maxLength={128}
                onChange={(event) => setProjectName(event.target.value)}
                placeholder="e.g. Product launch"
                value={projectName}
              />
            </label>
            <footer className="dialog-footer">
              <button onClick={() => setNaming(false)} type="button">
                Cancel
              </button>
              <button
                className="primary-button"
                disabled={!projectName.trim()}
                type="submit"
              >
                Choose folder
              </button>
            </footer>
          </form>
        </Dialog>
      ) : null}
    </main>
  );
}
