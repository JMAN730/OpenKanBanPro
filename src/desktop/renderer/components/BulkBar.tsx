import { Archive, CheckSquare, Download, Trash2, X } from "lucide-react";

import type { Column } from "../types";

interface BulkBarProps {
  count: number;
  columns: Column[];
  onClear: () => void;
  onExit: () => void;
  onMove: (columnId: string) => void;
  onExport: () => void;
  onDelete: () => void;
}

export function BulkBar({
  count,
  columns,
  onClear,
  onExit,
  onMove,
  onExport,
  onDelete,
}: BulkBarProps) {
  return (
    <section aria-label="Bulk actions" className="bulk-bar">
      <div>
        <CheckSquare aria-hidden="true" size={18} />
        <strong>{count} selected</strong>
      </div>
      <label>
        <span className="sr-only">Bulk move to</span>
        <select aria-label="Bulk move to" defaultValue="" disabled={!count}>
          <option disabled value="">
            Move to…
          </option>
          {columns.map((column) => (
            <option key={column.id} value={column.id}>
              {column.title}
            </option>
          ))}
        </select>
      </label>
      <button
        className="secondary-button compact-button"
        disabled={!count}
        onClick={() => {
          const select = document.querySelector<HTMLSelectElement>(
            'select[aria-label="Bulk move to"]',
          );
          if (select?.value) onMove(select.value);
        }}
        type="button"
      >
        <Archive aria-hidden="true" size={15} />
        Apply bulk move
      </button>
      <button disabled={!count} onClick={onExport} type="button">
        <Download aria-hidden="true" size={15} />
        Export selected
      </button>
      <button className="danger-button" disabled={!count} onClick={onDelete} type="button">
        <Trash2 aria-hidden="true" size={15} />
        Delete
      </button>
      <button disabled={!count} onClick={onClear} type="button">
        Clear
      </button>
      <button aria-label="Exit selection mode" onClick={onExit} type="button">
        <X aria-hidden="true" size={16} />
      </button>
    </section>
  );
}
