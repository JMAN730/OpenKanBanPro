import type { Board, Member, ProjectSnapshot, Ticket } from "../model/types";
import { csvRow, joinTags } from "./text-utils";
import { ALL_SCOPE, selectTickets, type ExportScope } from "./scope";
import { TICKET_FLAT_CSV_HEADER } from "./ticket";

export type ProjectCsvFormat = "flat-csv" | "jira-csv";

export interface ProjectCsvOptions {
  readonly scope?: ExportScope;
}

/**
 * Flat CSV columns, one row per selected Ticket. Matches the per-Ticket CSV
 * export contract exactly (`./ticket.ts`):
 * id,title,status,rank,assignee,tags,created,type,priority,startDate,dueDate,sprint,epic
 * Tags are `;`-joined so a multi-tag Ticket does not add stray CSV columns.
 */
function buildFlatCsv(tickets: readonly Ticket[]): string {
  const rows = tickets.map((ticket) =>
    csvRow([
      ticket.id,
      ticket.title,
      ticket.status,
      ticket.rank,
      ticket.assignee,
      joinTags(ticket.tags),
      ticket.created,
      ticket.type,
      ticket.priority,
      ticket.startDate ?? "",
      ticket.dueDate ?? "",
      ticket.sprint ?? "",
      ticket.epic ?? "",
    ]),
  );
  return `${[csvRow(TICKET_FLAT_CSV_HEADER), ...rows].join("\n")}\n`;
}

const JIRA_CSV_HEADER = [
  "Issue key",
  "Summary",
  "Issue Type",
  "Status",
  "Priority",
  "Assignee",
  "Labels",
  "Due Date",
  "Created",
];

/** Ticket.type -> Jira "Issue Type". Documented in fixtures/exports/README.md. */
const JIRA_ISSUE_TYPE: Readonly<Record<Ticket["type"], string>> = {
  task: "Task",
  bug: "Bug",
  feature: "Story",
  story: "Story",
  spike: "Task",
};

/** Ticket.priority -> Jira "Priority". Documented in fixtures/exports/README.md. */
const JIRA_PRIORITY: Readonly<Record<Ticket["priority"], string>> = {
  none: "Lowest",
  low: "Low",
  medium: "Medium",
  high: "High",
  critical: "Highest",
};

function statusLabel(ticket: Ticket, board: Board): string {
  const column = board.columns.find((entry) => entry.id === ticket.status);
  return column?.name ?? ticket.status;
}

function assigneeLabel(ticket: Ticket, membersById: Map<string, Member>): string {
  if (ticket.assignee === "") {
    return "";
  }
  return membersById.get(ticket.assignee)?.name ?? ticket.assignee;
}

/**
 * Jira-compatible CSV import shape. Only a fixed, documented column subset
 * is mapped; unsupported Jira import fields are out of scope for a core
 * export projection.
 */
function buildJiraCsv(
  tickets: readonly Ticket[],
  board: Board,
  members: readonly Member[],
): string {
  const membersById = new Map(members.map((member) => [member.id, member]));
  const rows = tickets.map((ticket) =>
    csvRow([
      ticket.id,
      ticket.title,
      JIRA_ISSUE_TYPE[ticket.type],
      statusLabel(ticket, board),
      JIRA_PRIORITY[ticket.priority],
      assigneeLabel(ticket, membersById),
      ticket.tags.join(" "),
      ticket.dueDate ?? "",
      ticket.created,
    ]),
  );
  return `${[csvRow(JIRA_CSV_HEADER), ...rows].join("\n")}\n`;
}

export function exportProjectCsv(
  snapshot: ProjectSnapshot,
  format: ProjectCsvFormat,
  options: ProjectCsvOptions = {},
): string {
  const tickets = selectTickets(snapshot, options.scope ?? ALL_SCOPE);
  switch (format) {
    case "flat-csv":
      return buildFlatCsv(tickets);
    case "jira-csv":
      return buildJiraCsv(tickets, snapshot.board, snapshot.members);
    default: {
      const exhaustive: never = format;
      throw new Error(`Unsupported Project CSV format: ${String(exhaustive)}`);
    }
  }
}
