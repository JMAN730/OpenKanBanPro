import { createHash } from "node:crypto";

import { parseDocument } from "yaml";

import { LIMITS } from "../model/limits";
import type {
  JsonValue,
  ProjectDiagnostic,
  Ticket,
  TicketAttachment,
  TicketLink,
  TicketPriority,
  TicketSubtask,
  TicketType,
} from "../model/types";
import { assertBoundedJsonValue, takeExtensions } from "./safe-data";
import { assertSafeBasename, PathPolicyError } from "../filesystem/path-policy";

const ticketIdPattern = /^[A-Za-z0-9_-]{1,128}$/u;
const linkTypes = new Set(["blocks", "relates_to", "duplicates", "parent"]);
const priorities = new Set(["none", "low", "medium", "high", "critical"]);
const ticketTypes = new Set(["task", "bug", "feature", "story", "spike"]);
const knownTicketKeys = new Set([
  "id",
  "title",
  "status",
  "rank",
  "assignee",
  "tags",
  "created",
  "type",
  "priority",
  "dueDate",
  "startDate",
  "sprint",
  "epic",
  "attachments",
  "links",
  "subtasks",
  "icon",
  "iconColor",
  "modified",
  "modifiedBy",
  "completedAt",
]);

export class TicketDecodeError extends Error {
  public constructor(
    public readonly code: string,
    public readonly field?: string,
  ) {
    super(code);
    this.name = "TicketDecodeError";
  }
}

export interface DecodedTicket {
  readonly ticket: Ticket;
  readonly diagnostics: readonly ProjectDiagnostic[];
  readonly source: string;
}

export function hashBytes(value: string | Uint8Array): string {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

function stringValue(
  value: unknown,
  fallback: string,
  field: string,
): string {
  if (value === undefined || value === null) {
    return fallback;
  }
  if (typeof value !== "string") {
    throw new TicketDecodeError("TICKET_FIELD_INVALID", field);
  }
  return value;
}

function optionalString(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }
  if (typeof value !== "string") {
    throw new TicketDecodeError("TICKET_FIELD_INVALID", field);
  }
  return value;
}

function normalizedDate(value: unknown, field: string): string | undefined {
  const source = optionalString(value, field);
  if (source === undefined) {
    return undefined;
  }
  const parsed = new Date(source);
  if (Number.isNaN(parsed.valueOf())) {
    throw new TicketDecodeError("TICKET_DATE_INVALID", field);
  }
  return parsed.toISOString().slice(0, 10);
}

function splitFrontmatter(source: string): {
  frontmatter: string;
  body: string;
} {
  if (!source.startsWith("---\n") && !source.startsWith("---\r\n")) {
    throw new TicketDecodeError("TICKET_FRONTMATTER_MISSING");
  }
  const normalized = source.replaceAll("\r\n", "\n");
  const end = normalized.indexOf("\n---\n", 4);
  if (end < 0) {
    throw new TicketDecodeError("TICKET_FRONTMATTER_UNTERMINATED");
  }
  const frontmatter = normalized.slice(4, end);
  if (Buffer.byteLength(frontmatter, "utf8") > LIMITS.ticketFrontmatterBytes) {
    throw new TicketDecodeError("TICKET_FRONTMATTER_LIMIT");
  }
  return {
    frontmatter,
    body: normalized.slice(end + 5).replace(/^\n/u, ""),
  };
}

function parseFrontmatter(source: string): Record<string, unknown> {
  const document = parseDocument(source, {
    uniqueKeys: true,
  });
  if (document.errors.length > 0 || document.warnings.length > 0) {
    throw new TicketDecodeError("TICKET_YAML_AMBIGUOUS");
  }
  let parsed: unknown;
  try {
    parsed = document.toJS({ maxAliasCount: 0 });
  } catch {
    throw new TicketDecodeError("TICKET_YAML_UNSAFE");
  }
  assertBoundedJsonValue(parsed);
  if (
    parsed === null ||
    typeof parsed !== "object" ||
    Array.isArray(parsed)
  ) {
    throw new TicketDecodeError("TICKET_FRONTMATTER_NOT_MAPPING");
  }
  return parsed;
}

function parseAttachments(
  value: unknown,
  relativePath: string,
): {
  attachments: TicketAttachment[];
  diagnostics: ProjectDiagnostic[];
} {
  if (value === undefined) {
    return { attachments: [], diagnostics: [] };
  }
  if (!Array.isArray(value)) {
    throw new TicketDecodeError("TICKET_FIELD_INVALID", "attachments");
  }
  const attachments: TicketAttachment[] = [];
  const diagnostics: ProjectDiagnostic[] = [];
  for (const entry of value) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      diagnostics.push({
        code: "ATTACHMENT_METADATA_INVALID",
        severity: "warning",
        classification: "corrupt",
        relativePath,
        field: "attachments",
        action: "Excluded invalid attachment metadata.",
        mutationAllowed: true,
      });
      continue;
    }
    const row = entry as Record<string, unknown>;
    if (
      typeof row["id"] !== "string" ||
      !ticketIdPattern.test(row["id"]) ||
      typeof row["filename"] !== "string"
    ) {
      diagnostics.push({
        code: "ATTACHMENT_METADATA_INVALID",
        severity: "warning",
        classification: "corrupt",
        relativePath,
        field: "attachments",
        action: "Excluded invalid attachment metadata.",
        mutationAllowed: true,
      });
      continue;
    }
    try {
      assertSafeBasename(row["filename"]);
    } catch (error) {
      if (!(error instanceof PathPolicyError)) {
        throw error;
      }
      diagnostics.push({
        code: "ATTACHMENT_PATH_REFUSED",
        severity: "warning",
        classification: "security",
        relativePath,
        field: "attachments",
        action: "Refused unsafe attachment metadata without dereferencing it.",
        mutationAllowed: true,
      });
      continue;
    }
    const known = new Set(["id", "filename", "mimeType", "size", "created"]);
    attachments.push({
      id: row["id"],
      filename: row["filename"],
      mimeType:
        typeof row["mimeType"] === "string"
          ? row["mimeType"]
          : "application/octet-stream",
      size:
        typeof row["size"] === "number" &&
        Number.isFinite(row["size"]) &&
        row["size"] >= 0
          ? row["size"]
          : 0,
      created:
        typeof row["created"] === "string" ? row["created"] : "1970-01-01",
      extensions: takeExtensions(row, known),
    });
  }
  return { attachments, diagnostics };
}

function parseLinks(
  value: unknown,
  relativePath: string,
): {
  links: TicketLink[];
  diagnostics: ProjectDiagnostic[];
} {
  if (value === undefined) {
    return { links: [], diagnostics: [] };
  }
  if (!Array.isArray(value)) {
    throw new TicketDecodeError("TICKET_FIELD_INVALID", "links");
  }
  const links: TicketLink[] = [];
  const diagnostics: ProjectDiagnostic[] = [];
  for (const entry of value) {
    if (
      entry === null ||
      typeof entry !== "object" ||
      Array.isArray(entry)
    ) {
      diagnostics.push({
        code: "TICKET_LINK_INVALID",
        severity: "warning",
        classification: "corrupt",
        relativePath,
        field: "links",
        action: "Excluded invalid relationship.",
        mutationAllowed: true,
      });
      continue;
    }
    const row = entry as Record<string, unknown>;
    if (
      typeof row["targetId"] !== "string" ||
      !ticketIdPattern.test(row["targetId"]) ||
      typeof row["type"] !== "string" ||
      !linkTypes.has(row["type"])
    ) {
      diagnostics.push({
        code: "TICKET_LINK_INVALID",
        severity: "warning",
        classification: "corrupt",
        relativePath,
        field: "links",
        action: "Excluded invalid relationship.",
        mutationAllowed: true,
      });
      continue;
    }
    links.push({
      targetId: row["targetId"],
      type: row["type"] as TicketLink["type"],
      ...(row["isInverse"] === true ? { isInverse: true as const } : {}),
    });
  }
  return { links, diagnostics };
}

function parseSubtasks(value: unknown): TicketSubtask[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new TicketDecodeError("TICKET_FIELD_INVALID", "subtasks");
  }
  return value.map((entry) => {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      throw new TicketDecodeError("TICKET_SUBTASK_INVALID", "subtasks");
    }
    const row = entry as Record<string, unknown>;
    if (
      typeof row["id"] !== "string" ||
      !ticketIdPattern.test(row["id"]) ||
      typeof row["title"] !== "string" ||
      row["title"].trim() === "" ||
      typeof row["done"] !== "boolean"
    ) {
      throw new TicketDecodeError("TICKET_SUBTASK_INVALID", "subtasks");
    }
    const known = new Set([
      "id",
      "title",
      "done",
      "description",
      "assignee",
      "dueDate",
      "created",
    ]);
    const description = optionalString(
      row["description"],
      "subtasks.description",
    );
    const assignee = optionalString(row["assignee"], "subtasks.assignee");
    const dueDate = normalizedDate(row["dueDate"], "subtasks.dueDate");
    const created = optionalString(row["created"], "subtasks.created");
    return {
      id: row["id"],
      title: row["title"],
      done: row["done"],
      ...(description === undefined ? {} : { description }),
      ...(assignee === undefined ? {} : { assignee }),
      ...(dueDate === undefined ? {} : { dueDate }),
      ...(created === undefined ? {} : { created }),
      extensions: takeExtensions(row, known),
    };
  });
}

export function decodeTicket(
  source: string,
  filenameStem: string,
  now: Date,
): DecodedTicket {
  const relativePath = `tickets/${filenameStem}.md`;
  const { frontmatter, body } = splitFrontmatter(source);
  const value = parseFrontmatter(frontmatter);

  const explicitId = value["id"];
  if (
    explicitId !== undefined &&
    (typeof explicitId !== "string" || explicitId !== filenameStem)
  ) {
    throw new TicketDecodeError("TICKET_ID_MISMATCH", "id");
  }
  if (!ticketIdPattern.test(filenameStem)) {
    throw new TicketDecodeError("TICKET_ID_INVALID", "id");
  }
  const id = filenameStem;
  const title = stringValue(value["title"], "Untitled", "title").trim();
  const status = stringValue(
    value["status"],
    "__uncategorized",
    "status",
  );
  const rank = stringValue(value["rank"], "a0", "rank");
  const assignee = stringValue(value["assignee"], "", "assignee");
  const tagsValue = value["tags"] ?? [];
  if (
    !Array.isArray(tagsValue) ||
    tagsValue.some((tag) => typeof tag !== "string")
  ) {
    throw new TicketDecodeError("TICKET_FIELD_INVALID", "tags");
  }
  const typeValue = stringValue(value["type"], "task", "type");
  if (!ticketTypes.has(typeValue)) {
    throw new TicketDecodeError("TICKET_FIELD_INVALID", "type");
  }
  const priorityValue = stringValue(value["priority"], "none", "priority");
  if (!priorities.has(priorityValue)) {
    throw new TicketDecodeError("TICKET_FIELD_INVALID", "priority");
  }
  const attachments = parseAttachments(value["attachments"], relativePath);
  const links = parseLinks(value["links"], relativePath);
  const customFields: Record<string, JsonValue> = {};
  for (const [key, item] of Object.entries(value)) {
    if (key.startsWith("field_")) {
      assertBoundedJsonValue(item);
      customFields[key] = item;
    }
  }
  const extensionKeys = new Set([...knownTicketKeys, ...Object.keys(customFields)]);

  const optional = {
    dueDate: normalizedDate(value["dueDate"], "dueDate"),
    startDate: normalizedDate(value["startDate"], "startDate"),
    sprint: optionalString(value["sprint"], "sprint"),
    epic: optionalString(value["epic"], "epic"),
    icon: optionalString(value["icon"], "icon"),
    iconColor: optionalString(value["iconColor"], "iconColor"),
    modified: optionalString(value["modified"], "modified"),
    modifiedBy: optionalString(value["modifiedBy"], "modifiedBy"),
    completedAt: optionalString(value["completedAt"], "completedAt"),
  };

  return {
    source,
    diagnostics: [...attachments.diagnostics, ...links.diagnostics],
    ticket: {
      id,
      title: title === "" ? "Untitled" : title,
      status,
      rank,
      assignee,
      tags: tagsValue as string[],
      created:
        normalizedDate(value["created"], "created") ??
        now.toISOString().slice(0, 10),
      type: typeValue as TicketType,
      priority: priorityValue as TicketPriority,
      body,
      hash: hashBytes(source),
      attachments: attachments.attachments,
      links: links.links,
      subtasks: parseSubtasks(value["subtasks"]),
      customFields,
      extensions: takeExtensions(value, extensionKeys),
      ...Object.fromEntries(
        Object.entries(optional).filter((entry) => entry[1] !== undefined),
      ),
    },
  };
}
