import { Document } from "flexsearch";

import type { CommentRecord, ProjectSnapshot, Ticket } from "../model/types";
import type { SearchHit, SearchIndexOptions } from "./types";

export type { SearchHit, SearchIndexOptions } from "./types";

interface IndexedTicket {
  [key: string]: string;
  id: string;
  title: string;
  body: string;
  tags: string;
  status: string;
  assignee: string;
  comments: string;
}

const FIELD_WEIGHT: Readonly<Record<string, number>> = {
  title: 5,
  tags: 4,
  comments: 3,
  body: 2,
  status: 1,
  assignee: 1,
};

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 200;
const MAX_QUERY_BYTES = 512;
const DEFAULT_SNIPPET_RADIUS = 60;

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/gu, " ").trim();
}

function commentsToText(record: CommentRecord | undefined): string {
  if (record === undefined || !record.available) {
    return "";
  }
  const parts: string[] = [];
  for (const entry of record.records) {
    const body = entry["body"];
    if (typeof body === "string" && body !== "") {
      parts.push(body);
    }
  }
  return parts.join("\n");
}

function toIndexedTicket(ticket: Ticket, comments: string): IndexedTicket {
  return {
    id: ticket.id,
    title: ticket.title,
    body: ticket.body,
    tags: ticket.tags.join(" "),
    status: ticket.status,
    assignee: ticket.assignee,
    comments,
  };
}

function extractWindow(
  source: string,
  term: string,
  radius: number,
): string | null {
  const normalized = normalizeWhitespace(source);
  if (normalized === "") {
    return null;
  }
  const at = normalized.toLowerCase().indexOf(term);
  if (at < 0) {
    return null;
  }
  const start = Math.max(0, at - radius);
  const end = Math.min(normalized.length, at + term.length + radius);
  const prefix = start > 0 ? "\u2026" : "";
  const suffix = end < normalized.length ? "\u2026" : "";
  return `${prefix}${normalized.slice(start, end)}${suffix}`;
}

function buildSnippet(
  doc: IndexedTicket | null,
  query: string,
  radius: number,
): string {
  if (doc === null) {
    return "";
  }
  const terms = query
    .toLowerCase()
    .split(/\s+/u)
    .filter((term) => term.length > 0);
  for (const source of [doc.title, doc.body, doc.comments, doc.tags]) {
    for (const term of terms) {
      const window = extractWindow(source, term, radius);
      if (window !== null) {
        return window;
      }
    }
  }
  return normalizeWhitespace(doc.title);
}

/**
 * Incremental, bounded FlexSearch index over a Project's Tickets.
 *
 * Pure Node: no Electron, filesystem, or renderer imports. Callers own
 * loading the initial snapshot and feeding subsequent Ticket mutations
 * through `upsertTicket`/`removeTicket`.
 */
export class ProjectSearchIndex {
  private readonly document: Document<IndexedTicket>;
  private readonly ids = new Set<string>();
  private readonly snippetRadius: number;

  public constructor(options: SearchIndexOptions = {}) {
    this.snippetRadius = Math.max(
      0,
      options.snippetRadius ?? DEFAULT_SNIPPET_RADIUS,
    );
    this.document = new Document<IndexedTicket>({
      document: {
        id: "id",
        store: true,
        index: [
          { field: "title", tokenize: "forward" },
          { field: "tags", tokenize: "forward" },
          { field: "comments", tokenize: "forward" },
          { field: "body", tokenize: "forward" },
          { field: "status", tokenize: "strict" },
          { field: "assignee", tokenize: "strict" },
        ],
      },
    });
  }

  /** Replaces the index contents with every Ticket in the snapshot. */
  public indexSnapshot(snapshot: ProjectSnapshot): void {
    this.clear();
    const commentsByTicket = new Map<string, CommentRecord>(
      snapshot.comments.map((record) => [record.ticketId, record]),
    );
    for (const ticket of snapshot.tickets) {
      this.upsertTicket(ticket, commentsByTicket.get(ticket.id));
    }
  }

  /** Adds a Ticket to the index or reindexes it if already present. */
  public upsertTicket(ticket: Ticket, comments?: CommentRecord): void {
    const doc = toIndexedTicket(ticket, commentsToText(comments));
    this.document.update(ticket.id, doc);
    this.ids.add(ticket.id);
  }

  /** Removes a Ticket from the index. No-op if it was never indexed. */
  public removeTicket(ticketId: string): void {
    if (!this.ids.has(ticketId)) {
      return;
    }
    this.document.remove(ticketId);
    this.ids.delete(ticketId);
  }

  /** Drops every indexed Ticket. */
  public clear(): void {
    for (const id of this.ids) {
      this.document.remove(id);
    }
    this.ids.clear();
  }

  /** Number of currently indexed Tickets. */
  public size(): number {
    return this.ids.size;
  }

  /**
   * Returns ranked Ticket ids with a text snippet per hit. Query and limit
   * are bounded so a hostile or malformed query cannot force unbounded work.
   */
  public query(query: string, limit: number = DEFAULT_LIMIT): SearchHit[] {
    const trimmed = query.trim().slice(0, MAX_QUERY_BYTES);
    if (trimmed === "" || this.ids.size === 0) {
      return [];
    }
    const boundedLimit = Math.max(1, Math.min(Math.trunc(limit), MAX_LIMIT));

    const results = this.document.search(trimmed, {
      enrich: true,
      merge: true,
      limit: boundedLimit,
    });

    return results.map((entry, index) => {
      const fields = entry.field ?? [];
      const weight = fields.reduce(
        (sum, field) => sum + (FIELD_WEIGHT[field] ?? 1),
        0,
      );
      const doc = entry.doc ?? null;
      return {
        ticketId: String(entry.id),
        score: weight * 1000 - index,
        matchedFields: fields,
        snippet: buildSnippet(doc, trimmed, this.snippetRadius),
      };
    });
  }
}
