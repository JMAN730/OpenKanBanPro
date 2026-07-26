import { stringify } from "yaml";

import type { Board, JsonValue, Ticket, TicketLink, TicketSubtask } from "../model/types";
import { csvRow, joinTags, trimTrailingWhitespace } from "./text-utils";

export type TicketTextExportFormat = "md" | "txt" | "json" | "yaml" | "csv";

export interface TicketExportOptions {
  /** Resolves the human Column name for the "Status" row in `md` exports. */
  readonly board?: Board;
}

const FLAT_CSV_HEADER = [
  "id",
  "title",
  "status",
  "rank",
  "assignee",
  "tags",
  "created",
  "type",
  "priority",
  "startDate",
  "dueDate",
  "sprint",
  "epic",
];

function statusLabel(ticket: Ticket, board: Board | undefined): string {
  const column = board?.columns.find((entry) => entry.id === ticket.status);
  return column?.name ?? ticket.status;
}

function subtaskProjection(subtask: TicketSubtask): Record<string, JsonValue> {
  return {
    id: subtask.id,
    title: subtask.title,
    done: subtask.done,
    ...(subtask.assignee === undefined ? {} : { assignee: subtask.assignee }),
  };
}

function linkProjection(link: TicketLink): Record<string, JsonValue> {
  return {
    targetId: link.targetId,
    type: link.type,
  };
}

/**
 * Canonical structured projection shared by the `json` and `yaml` formats.
 * Bookkeeping fields (hash, extensions, attachments, modified/modifiedBy,
 * completedAt) are intentionally excluded; they are not part of the
 * portable per-Ticket export contract.
 */
function buildTicketProjection(ticket: Ticket): Record<string, JsonValue> {
  return {
    id: ticket.id,
    title: ticket.title,
    status: ticket.status,
    rank: ticket.rank,
    assignee: ticket.assignee,
    tags: [...ticket.tags],
    created: ticket.created,
    type: ticket.type,
    ...(ticket.priority === "none" ? {} : { priority: ticket.priority }),
    ...(ticket.startDate === undefined ? {} : { startDate: ticket.startDate }),
    ...(ticket.dueDate === undefined ? {} : { dueDate: ticket.dueDate }),
    ...(ticket.sprint === undefined ? {} : { sprint: ticket.sprint }),
    ...(ticket.epic === undefined ? {} : { epic: ticket.epic }),
    ...(ticket.icon === undefined ? {} : { icon: ticket.icon }),
    ...(ticket.iconColor === undefined ? {} : { iconColor: ticket.iconColor }),
    ...ticket.customFields,
    ...(ticket.subtasks.length === 0
      ? {}
      : { subtasks: ticket.subtasks.map(subtaskProjection) }),
    ...(ticket.links.length === 0
      ? {}
      : { links: ticket.links.map(linkProjection) }),
    body: trimTrailingWhitespace(ticket.body),
  };
}

/** Shared "Status/Priority/Type/..." header block for prose Ticket notes. */
export function ticketHeaderFieldLines(
  ticket: Ticket,
  board: Board | undefined,
): string[] {
  const fieldLines: string[] = [`Status: ${statusLabel(ticket, board)}`];
  if (ticket.priority !== "none") {
    fieldLines.push(`Priority: ${ticket.priority}`);
  }
  fieldLines.push(`Type: ${ticket.type}`);
  if (ticket.assignee !== "") {
    fieldLines.push(`Assignee: ${ticket.assignee}`);
  }
  if (ticket.sprint !== undefined) {
    fieldLines.push(`Sprint: ${ticket.sprint}`);
  }
  if (ticket.epic !== undefined) {
    fieldLines.push(`Epic: ${ticket.epic}`);
  }
  if (ticket.tags.length > 0) {
    fieldLines.push(`Tags: ${ticket.tags.join(", ")}`);
  }
  return fieldLines;
}

/** Subtask checklist lines shared by the `md` format and the Obsidian note builder. */
export function ticketSubtaskLines(ticket: Ticket): string[] {
  return ticket.subtasks.map(
    (subtask) => `- [${subtask.done ? "x" : " "}] ${subtask.title}`,
  );
}

function exportMarkdown(ticket: Ticket, board: Board | undefined): string {
  const lines = [
    `# ${ticket.title}`,
    "",
    ...ticketHeaderFieldLines(ticket, board),
    "",
    "## Body",
    "",
    trimTrailingWhitespace(ticket.body),
  ];

  const subtaskLines = ticketSubtaskLines(ticket);
  if (subtaskLines.length > 0) {
    lines.push("", "## Subtasks", "", ...subtaskLines);
  }

  return `${lines.join("\n")}\n`;
}

function exportPlainText(ticket: Ticket): string {
  const lines = [ticket.title, `Status: ${ticket.status}`];
  if (ticket.priority !== "none") {
    lines.push(`Priority: ${ticket.priority}`);
  }
  lines.push(`Type: ${ticket.type}`);
  if (ticket.assignee !== "") {
    lines.push(`Assignee: ${ticket.assignee}`);
  }
  lines.push("", trimTrailingWhitespace(ticket.body));
  return `${lines.join("\n")}\n`;
}

function exportJson(ticket: Ticket): string {
  return `${JSON.stringify(buildTicketProjection(ticket), null, 2)}\n`;
}

function exportYaml(ticket: Ticket): string {
  return stringify(buildTicketProjection(ticket), {
    lineWidth: 0,
    sortMapEntries: false,
  });
}

function exportCsv(ticket: Ticket): string {
  const row = [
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
  ];
  return `${csvRow(FLAT_CSV_HEADER)}\n${csvRow(row)}\n`;
}

/**
 * Deterministic single-Ticket text export. PDF is a binary format handled
 * separately by `./ticket-pdf`; see `./index.ts` for the combined
 * `exportTicket` entry point that also dispatches `pdf`.
 */
export function exportTicketText(
  ticket: Ticket,
  format: TicketTextExportFormat,
  options: TicketExportOptions = {},
): string {
  switch (format) {
    case "md":
      return exportMarkdown(ticket, options.board);
    case "txt":
      return exportPlainText(ticket);
    case "json":
      return exportJson(ticket);
    case "yaml":
      return exportYaml(ticket);
    case "csv":
      return exportCsv(ticket);
    default: {
      const exhaustive: never = format;
      throw new Error(`Unsupported Ticket export format: ${String(exhaustive)}`);
    }
  }
}

export { buildTicketProjection, FLAT_CSV_HEADER as TICKET_FLAT_CSV_HEADER };
