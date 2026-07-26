import { Filter, Search, X } from "lucide-react";

import type { Member, Priority } from "../types";

export interface TicketFilters {
  query: string;
  priority: Priority | "all";
  assigneeId: string;
  tag: string;
}

interface FilterBarProps {
  filters: TicketFilters;
  members: Member[];
  resultCount: number;
  totalCount: number;
  onChange: (filters: TicketFilters) => void;
}

export function FilterBar({
  filters,
  members,
  resultCount,
  totalCount,
  onChange,
}: FilterBarProps) {
  const active =
    filters.query ||
    filters.priority !== "all" ||
    filters.assigneeId !== "all" ||
    filters.tag;
  return (
    <section aria-label="Ticket filters" className="filter-bar">
      <div className="inline-search">
        <Search aria-hidden="true" size={15} />
        <label className="sr-only" htmlFor="view-filter-query">
          Filter visible tickets
        </label>
        <input
          id="view-filter-query"
          onChange={(event) =>
            onChange({ ...filters, query: event.target.value })
          }
          placeholder="Filter visible tickets"
          value={filters.query}
        />
      </div>
      <label>
        <span className="sr-only">Priority filter</span>
        <select
          onChange={(event) =>
            onChange({
              ...filters,
              priority: event.target.value as TicketFilters["priority"],
            })
          }
          value={filters.priority}
        >
          <option value="all">Any priority</option>
          <option value="critical">Critical</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
          <option value="none">No priority</option>
        </select>
      </label>
      <label>
        <span className="sr-only">Assignee filter</span>
        <select
          onChange={(event) =>
            onChange({ ...filters, assigneeId: event.target.value })
          }
          value={filters.assigneeId}
        >
          <option value="all">Any assignee</option>
          <option value="unassigned">Unassigned</option>
          {members.map((member) => (
            <option key={member.id} value={member.id}>
              {member.name}
            </option>
          ))}
        </select>
      </label>
      <label className="tag-filter">
        <span className="sr-only">Tag filter</span>
        <Filter aria-hidden="true" size={14} />
        <input
          onChange={(event) => onChange({ ...filters, tag: event.target.value })}
          placeholder="Tag"
          value={filters.tag}
        />
      </label>
      <span className="filter-count">
        {resultCount} of {totalCount}
      </span>
      {active ? (
        <button
          className="text-button"
          onClick={() =>
            onChange({
              query: "",
              priority: "all",
              assigneeId: "all",
              tag: "",
            })
          }
          type="button"
        >
          <X aria-hidden="true" size={14} />
          Clear
        </button>
      ) : null}
    </section>
  );
}
