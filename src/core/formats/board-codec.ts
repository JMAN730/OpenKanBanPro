import type { Board } from "../model/types";
import { boardDocumentSchema, type BoardDocument } from "../model/schemas";
import { assertBoundedJsonValue, takeExtensions } from "./safe-data";

export class BoardDecodeError extends Error {
  public constructor(public readonly code: string) {
    super(code);
    this.name = "BoardDecodeError";
  }
}

const rootKeys = new Set([
  "version",
  "columns",
  "tagColors",
  "fieldDefinitions",
  "displaySettings",
  "sprints",
  "epics",
  "ganttConfig",
]);

export function parseBoardDocument(source: string): BoardDocument {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new BoardDecodeError("BOARD_JSON_INVALID");
  }
  assertBoundedJsonValue(value);
  const parsed = boardDocumentSchema.safeParse(value);
  if (!parsed.success) {
    throw new BoardDecodeError("BOARD_SCHEMA_INVALID");
  }
  return parsed.data;
}

export function normalizeV8Board(document: BoardDocument): Board {
  if (document.version !== 8) {
    throw new BoardDecodeError("BOARD_VERSION_UNSUPPORTED");
  }
  const columnKnown = new Set(["id", "name", "order", "color"]);
  const fieldKnown = new Set([
    "id",
    "yamlKey",
    "name",
    "dataType",
    "builtIn",
    "order",
    "visible",
    "showOnCard",
    "options",
    "defaultValue",
    "linkProfiles",
    "scope",
  ]);
  const sprintKnown = new Set([
    "id",
    "name",
    "startDate",
    "endDate",
    "color",
    "created",
  ]);
  const epicKnown = new Set([
    "id",
    "name",
    "color",
    "description",
    "targetDate",
    "icon",
    "iconColor",
    "created",
  ]);

  return {
    version: 8,
    columns: document.columns
      .map((column) => ({
        id: column.id,
        name: column.name,
        order: column.order,
        ...(column.color === undefined ? {} : { color: column.color }),
        extensions: takeExtensions(column, columnKnown),
      }))
      .sort((left, right) => left.order - right.order),
    tagColors: document.tagColors,
    fieldDefinitions: document.fieldDefinitions
      .map((field) => ({
        id: field.id,
        yamlKey: field.yamlKey,
        name: field.name,
        dataType: field.dataType,
        builtIn: field.builtIn,
        order: field.order,
        visible: field.visible,
        showOnCard: field.showOnCard,
        ...(field.options === undefined ? {} : { options: field.options }),
        ...(field.defaultValue === undefined
          ? {}
          : { defaultValue: field.defaultValue }),
        ...(field.linkProfiles === undefined
          ? {}
          : { linkProfiles: field.linkProfiles }),
        ...(field.scope === undefined ? {} : { scope: field.scope }),
        extensions: takeExtensions(field, fieldKnown),
      }))
      .sort((left, right) => left.order - right.order),
    displaySettings: document.displaySettings,
    sprints: (document.sprints ?? []).map((sprint) => ({
      id: sprint.id,
      name: sprint.name,
      startDate: sprint.startDate,
      endDate: sprint.endDate,
      color: sprint.color,
      created: sprint.created,
      extensions: takeExtensions(sprint, sprintKnown),
    })),
    epics: (document.epics ?? []).map((epic) => ({
      id: epic.id,
      name: epic.name,
      color: epic.color,
      description: epic.description,
      targetDate: epic.targetDate,
      icon: epic.icon as never,
      iconColor: epic.iconColor as never,
      created: epic.created,
      extensions: takeExtensions(epic, epicKnown),
    })),
    ganttConfig: document.ganttConfig ?? {
      scheduleMode: "field_mapping",
      startFieldYamlKey: "__created",
      endFieldYamlKey: "dueDate",
    },
    extensions: takeExtensions(document, rootKeys),
  };
}

