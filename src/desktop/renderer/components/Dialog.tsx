import type { ReactNode } from "react";
import { X } from "lucide-react";

interface DialogProps {
  title: string;
  description?: string;
  children: ReactNode;
  onClose: () => void;
  className?: string;
}

export function Dialog({
  title,
  description,
  children,
  onClose,
  className = "",
}: DialogProps) {
  const headingId = `dialog-${title.toLowerCase().replaceAll(/[^a-z0-9]+/gu, "-")}`;
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- backdrop dismiss
    <div className="dialog-backdrop" onMouseDown={onClose}>
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- dialog surface must not close backdrop */}
      <section
        aria-labelledby={headingId}
        aria-modal="true"
        className={`dialog-surface ${className}`}
        onMouseDown={(event) => event.stopPropagation()}
        role="dialog"
      >
        <header className="dialog-header">
          <div>
            <p className="eyebrow">Open Kanban</p>
            <h2 id={headingId}>{title}</h2>
            {description ? <p className="dialog-description">{description}</p> : null}
          </div>
          <button
            aria-label={`Close ${title}`}
            className="icon-button"
            onClick={onClose}
            type="button"
          >
            <X aria-hidden="true" size={18} />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}
