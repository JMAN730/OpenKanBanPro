import type {
  Board,
  CommentRecord,
  JsonValue,
  Member,
  ProjectSnapshot,
} from "../model/types";
import { buildTicketProjection } from "./ticket";
import { ALL_SCOPE, selectTickets, type ExportScope } from "./scope";

export interface ProjectJsonSnapshotOptions {
  readonly scope?: ExportScope;
  readonly includeBoardMetadata?: boolean;
  readonly includeComments?: boolean;
  readonly includeActivity?: boolean;
  readonly includeProfiles?: boolean;
  readonly now?: () => Date;
}

export function boardProjection(board: Board): Record<string, JsonValue> {
  return {
    ...board.extensions,
    version: board.version,
    columns: board.columns.map((column) => ({
      ...column.extensions,
      id: column.id,
      name: column.name,
      order: column.order,
      ...(column.color === undefined ? {} : { color: column.color }),
    })),
    tagColors: board.tagColors,
    fieldDefinitions: board.fieldDefinitions.map((field) => ({
      ...field.extensions,
      id: field.id,
      yamlKey: field.yamlKey,
      name: field.name,
      dataType: field.dataType,
      builtIn: field.builtIn,
      order: field.order,
      visible: field.visible,
      showOnCard: field.showOnCard,
      ...(field.options === undefined ? {} : { options: [...field.options] }),
      ...(field.defaultValue === undefined
        ? {}
        : { defaultValue: field.defaultValue }),
      ...(field.linkProfiles === undefined
        ? {}
        : { linkProfiles: [...field.linkProfiles] }),
      ...(field.scope === undefined ? {} : { scope: field.scope }),
    })),
    displaySettings: board.displaySettings,
    sprints: board.sprints.map((sprint) => ({
      ...sprint.extensions,
      id: sprint.id,
      name: sprint.name,
      startDate: sprint.startDate,
      endDate: sprint.endDate,
      color: sprint.color,
      created: sprint.created,
    })),
    epics: board.epics.map((epic) => ({
      ...epic.extensions,
      id: epic.id,
      name: epic.name,
      color: epic.color,
      description: epic.description,
      targetDate: epic.targetDate,
      icon: epic.icon,
      iconColor: epic.iconColor,
      created: epic.created,
    })),
    ganttConfig: board.ganttConfig,
  };
}

export function commentsProjection(
  comments: readonly CommentRecord[],
  ticketIds: ReadonlySet<string>,
): Record<string, JsonValue> {
  const result: Record<string, JsonValue> = {};
  for (const record of comments) {
    if (
      !record.available ||
      record.records.length === 0 ||
      !ticketIds.has(record.ticketId)
    ) {
      continue;
    }
    result[record.ticketId] = record.records.map((entry) => ({ ...entry }));
  }
  return result;
}

function activityProjection(
  activity: ProjectSnapshot["activity"],
  ticketIds: ReadonlySet<string>,
): JsonValue[] {
  return activity
    .filter((entry) => ticketIds.has(entry.ticketId))
    .map((entry) => ({
      ticketId: entry.ticketId,
      timestamp: entry.timestamp,
      action: entry.action,
      ...(entry.field === undefined ? {} : { field: entry.field }),
      data: { ...entry.data },
    }));
}

/** Drops free-text Member fields (persona/mandate/body) before export. */
function redactedProfile(member: Member): Record<string, JsonValue> {
  return {
    id: member.id,
    name: member.name,
    kind: member.kind,
    ...(member.status === undefined ? {} : { status: member.status }),
    ...(member.reportsTo === undefined ? {} : { reportsTo: member.reportsTo }),
  };
}

/**
 * Direct UTF-8 JSON document (never ZIP-wrapped), per the resolved export
 * contract. Sections beyond `tickets` are opt-in.
 */
export function exportProjectJsonSnapshot(
  snapshot: ProjectSnapshot,
  options: ProjectJsonSnapshotOptions = {},
): string {
  const scope = options.scope ?? ALL_SCOPE;
  const tickets = selectTickets(snapshot, scope);
  const ticketIds = new Set(tickets.map((ticket) => ticket.id));
  const now = options.now ?? (() => new Date());

  const document: Record<string, JsonValue> = {
    format: "project-json-snapshot",
    schemaVersion: 1,
    projectId: snapshot.projectId,
    revision: snapshot.revision,
    exportedAt: now().toISOString(),
    tickets: tickets.map((ticket) => buildTicketProjection(ticket)),
    ...(options.includeBoardMetadata === true
      ? { board: boardProjection(snapshot.board) }
      : {}),
    ...(options.includeComments === true
      ? { comments: commentsProjection(snapshot.comments, ticketIds) }
      : {}),
    ...(options.includeActivity === true
      ? { activity: activityProjection(snapshot.activity, ticketIds) }
      : {}),
    ...(options.includeProfiles === true
      ? { members: snapshot.members.map(redactedProfile) }
      : {}),
  };

  return `${JSON.stringify(document, null, 2)}\n`;
}
