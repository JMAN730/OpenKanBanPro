import { zipSync } from "fflate";

import { assertSafeBasename } from "../filesystem/path-policy";
import { encodeTicket } from "../formats/ticket-writer";
import type { Board, CommentRecord, ProjectSnapshot, Ticket } from "../model/types";
import { EXPORT_LIMITS, ExportLimitError } from "./limits";
import { boardProjection, commentsProjection } from "./project-json";
import { ALL_SCOPE, selectTickets, type ExportScope } from "./scope";
import {
  trimTrailingWhitespace,
} from "./text-utils";
import { ticketHeaderFieldLines, ticketSubtaskLines } from "./ticket";
import { assertSafeZipEntryPath, slugify, uniqueSlug } from "./zip-paths";

export type ProjectZipFormat = "markdown-bundle" | "obsidian-vault";

export interface ProjectZipOptions {
  readonly scope?: ExportScope;
  readonly includeAttachments?: boolean;
  readonly includeComments?: boolean;
  /** Markdown bundle only; ignored for the Obsidian vault. */
  readonly includeBoardMetadata?: boolean;
  /**
   * Attachment bytes are not part of `ProjectSnapshot`; the caller (which
   * owns filesystem access) supplies them synchronously so this module
   * stays pure Node with no I/O of its own.
   */
  readonly getAttachmentContent?: (
    ticketId: string,
    filename: string,
  ) => Uint8Array | undefined;
  readonly now?: () => Date;
}

const textEncoder = new TextEncoder();

function utf8(text: string): Uint8Array {
  return textEncoder.encode(text);
}

class ZipEntryCollector {
  private readonly files: Record<string, Uint8Array> = {};
  private totalBytes = 0;

  public add(path: string, content: Uint8Array): void {
    assertSafeZipEntryPath(path);
    if (Object.prototype.hasOwnProperty.call(this.files, path)) {
      throw new ExportLimitError("ZIP_ENTRY_DUPLICATE");
    }
    if (Object.keys(this.files).length >= EXPORT_LIMITS.maxArchiveEntries) {
      throw new ExportLimitError("ZIP_ENTRY_COUNT_LIMIT");
    }
    if (content.byteLength > EXPORT_LIMITS.maxEntryBytes) {
      throw new ExportLimitError("ZIP_ENTRY_TOO_LARGE");
    }
    this.totalBytes += content.byteLength;
    if (this.totalBytes > EXPORT_LIMITS.maxTotalUncompressedBytes) {
      throw new ExportLimitError("ZIP_TOTAL_TOO_LARGE");
    }
    this.files[path] = content;
  }

  public build(mtime: Date): Uint8Array {
    return zipSync(this.files, { mtime });
  }
}

function addAttachments(
  collector: ZipEntryCollector,
  tickets: readonly Ticket[],
  getAttachmentContent: ProjectZipOptions["getAttachmentContent"],
): void {
  for (const ticket of tickets) {
    for (const attachment of ticket.attachments) {
      assertSafeBasename(attachment.filename);
      const content = getAttachmentContent?.(ticket.id, attachment.filename);
      if (content === undefined) {
        continue;
      }
      collector.add(`attachments/${ticket.id}/${attachment.filename}`, content);
    }
  }
}

function buildIndexMarkdown(board: Board, tickets: readonly Ticket[]): string {
  const byColumn = new Map<string, Ticket[]>();
  for (const ticket of tickets) {
    const list = byColumn.get(ticket.status) ?? [];
    list.push(ticket);
    byColumn.set(ticket.status, list);
  }
  const sortedColumns = [...board.columns].sort((a, b) => a.order - b.order);
  const knownColumnIds = new Set(sortedColumns.map((column) => column.id));

  const lines: string[] = ["# Project export index"];
  for (const column of sortedColumns) {
    const columnTickets = byColumn.get(column.id);
    if (columnTickets === undefined || columnTickets.length === 0) {
      continue;
    }
    lines.push("", `## ${column.name}`, "");
    for (const ticket of columnTickets) {
      lines.push(`- [${ticket.title}](tickets/${ticket.id}.md)`);
    }
  }
  const uncategorized = tickets.filter(
    (ticket) => !knownColumnIds.has(ticket.status),
  );
  if (uncategorized.length > 0) {
    lines.push("", "## Uncategorized", "");
    for (const ticket of uncategorized) {
      lines.push(`- [${ticket.title}](tickets/${ticket.id}.md)`);
    }
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Markdown bundle ZIP: `index.md`, one portable Markdown+frontmatter file
 * per Ticket, and optional `board.json`/`comments.json`/attachments. Layout
 * matches `fixtures/exports/markdown-bundle.layout.json`.
 */
function buildMarkdownBundleZip(
  snapshot: ProjectSnapshot,
  options: ProjectZipOptions,
): Uint8Array {
  const tickets = selectTickets(snapshot, options.scope ?? ALL_SCOPE);
  const collector = new ZipEntryCollector();

  collector.add("index.md", utf8(buildIndexMarkdown(snapshot.board, tickets)));
  for (const ticket of tickets) {
    collector.add(`tickets/${ticket.id}.md`, utf8(encodeTicket(ticket)));
  }
  if (options.includeBoardMetadata === true) {
    const boardDoc = boardProjection(snapshot.board);
    collector.add("board.json", utf8(`${JSON.stringify(boardDoc, null, 2)}\n`));
  }
  if (options.includeComments === true) {
    const ticketIds = new Set(tickets.map((ticket) => ticket.id));
    const commentsDoc = commentsProjection(snapshot.comments, ticketIds);
    if (Object.keys(commentsDoc).length > 0) {
      collector.add(
        "comments.json",
        utf8(`${JSON.stringify(commentsDoc, null, 2)}\n`),
      );
    }
  }
  if (options.includeAttachments === true) {
    addAttachments(collector, tickets, options.getAttachmentContent);
  }

  return collector.build((options.now ?? (() => new Date()))());
}

function ticketTitleSlug(ticket: Ticket): string {
  return `${ticket.id}-${slugify(ticket.title, ticket.id)}`;
}

function commentLines(record: CommentRecord | undefined): string[] {
  if (record === undefined || !record.available || record.records.length === 0) {
    return [];
  }
  const lines = ["", "## Comments", ""];
  for (const entry of record.records) {
    const body = entry["body"];
    const authorName = entry["authorDisplayName"];
    const authorId = entry["authorId"];
    const author =
      typeof authorName === "string"
        ? authorName
        : typeof authorId === "string"
          ? authorId
          : "unknown";
    lines.push(`- **${author}:** ${typeof body === "string" ? body : ""}`);
  }
  return lines;
}

function buildObsidianNote(
  ticket: Ticket,
  board: Board,
  comments: CommentRecord | undefined,
  includeAttachments: boolean,
): string {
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

  if (includeAttachments && ticket.attachments.length > 0) {
    lines.push("", "## Attachments", "");
    for (const attachment of ticket.attachments) {
      lines.push(`![[attachments/${ticket.id}/${attachment.filename}]]`);
    }
  }

  lines.push(...commentLines(comments));

  return `${lines.join("\n")}\n`;
}

/**
 * Obsidian vault ZIP: one note per Ticket under `Epics/<slug>/`,
 * `Sprints/<slug>/`, or `Tickets/`, plus `_index.md` for every nonempty
 * epic/sprint. Comments are embedded in the owning note; no `.obsidian/`
 * configuration directory is injected. Layout matches
 * `fixtures/exports/obsidian-vault.layout.json`.
 */
function buildObsidianVaultZip(
  snapshot: ProjectSnapshot,
  options: ProjectZipOptions,
): Uint8Array {
  const tickets = selectTickets(snapshot, options.scope ?? ALL_SCOPE);
  const { board } = snapshot;
  const epicsById = new Map(board.epics.map((epic) => [epic.id, epic]));
  const sprintsById = new Map(board.sprints.map((sprint) => [sprint.id, sprint]));

  const usedSlugs = new Set<string>();
  const epicSlugs = new Map<string, string>();
  for (const epic of board.epics) {
    epicSlugs.set(epic.id, uniqueSlug(slugify(epic.name, epic.id), usedSlugs));
  }
  const sprintSlugs = new Map<string, string>();
  for (const sprint of board.sprints) {
    sprintSlugs.set(
      sprint.id,
      uniqueSlug(slugify(sprint.name, sprint.id), usedSlugs),
    );
  }

  const notePathByTicket = new Map<string, string>();
  for (const ticket of tickets) {
    const titleSlug = ticketTitleSlug(ticket);
    const epicSlug = ticket.epic !== undefined ? epicSlugs.get(ticket.epic) : undefined;
    const sprintSlug =
      ticket.sprint !== undefined ? sprintSlugs.get(ticket.sprint) : undefined;
    const path =
      epicSlug !== undefined
        ? `Epics/${epicSlug}/${titleSlug}.md`
        : sprintSlug !== undefined
          ? `Sprints/${sprintSlug}/${titleSlug}.md`
          : `Tickets/${titleSlug}.md`;
    notePathByTicket.set(ticket.id, path);
  }

  const collector = new ZipEntryCollector();
  const commentsByTicket = new Map(
    snapshot.comments.map((record) => [record.ticketId, record]),
  );

  for (const ticket of tickets) {
    const path = notePathByTicket.get(ticket.id);
    if (path === undefined) {
      continue;
    }
    const note = buildObsidianNote(
      ticket,
      board,
      options.includeComments === true ? commentsByTicket.get(ticket.id) : undefined,
      options.includeAttachments === true,
    );
    collector.add(path, utf8(note));
  }

  if (options.includeAttachments === true) {
    addAttachments(collector, tickets, options.getAttachmentContent);
  }

  const ticketsByEpic = new Map<string, Ticket[]>();
  const ticketsBySprint = new Map<string, Ticket[]>();
  for (const ticket of tickets) {
    if (ticket.epic !== undefined && epicsById.has(ticket.epic)) {
      const list = ticketsByEpic.get(ticket.epic) ?? [];
      list.push(ticket);
      ticketsByEpic.set(ticket.epic, list);
    }
    if (ticket.sprint !== undefined && sprintsById.has(ticket.sprint)) {
      const list = ticketsBySprint.get(ticket.sprint) ?? [];
      list.push(ticket);
      ticketsBySprint.set(ticket.sprint, list);
    }
  }

  function noteLink(ticket: Ticket): string {
    const path = notePathByTicket.get(ticket.id) ?? "";
    return `- [[${path.replace(/\.md$/u, "")}|${ticket.title}]]`;
  }

  for (const [epicId, epicTickets] of ticketsByEpic) {
    const epic = epicsById.get(epicId);
    const slug = epicSlugs.get(epicId);
    if (epic === undefined || slug === undefined || epicTickets.length === 0) {
      continue;
    }
    const lines = [`# ${epic.name}`, "", ...epicTickets.map(noteLink)];
    collector.add(`Epics/${slug}/_index.md`, utf8(`${lines.join("\n")}\n`));
  }
  for (const [sprintId, sprintTickets] of ticketsBySprint) {
    const sprint = sprintsById.get(sprintId);
    const slug = sprintSlugs.get(sprintId);
    if (sprint === undefined || slug === undefined || sprintTickets.length === 0) {
      continue;
    }
    const lines = [`# ${sprint.name}`, "", ...sprintTickets.map(noteLink)];
    collector.add(`Sprints/${slug}/_index.md`, utf8(`${lines.join("\n")}\n`));
  }

  return collector.build((options.now ?? (() => new Date()))());
}

export function exportProjectZip(
  snapshot: ProjectSnapshot,
  format: ProjectZipFormat,
  options: ProjectZipOptions = {},
): Uint8Array {
  switch (format) {
    case "markdown-bundle":
      return buildMarkdownBundleZip(snapshot, options);
    case "obsidian-vault":
      return buildObsidianVaultZip(snapshot, options);
    default: {
      const exhaustive: never = format;
      throw new Error(`Unsupported Project ZIP format: ${String(exhaustive)}`);
    }
  }
}
