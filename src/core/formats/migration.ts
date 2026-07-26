import type { BoardDocument } from "../model/schemas";
import type { JsonValue, Ticket } from "../model/types";

interface BuiltInField {
  readonly id: string;
  readonly yamlKey: string;
  readonly name: string;
  readonly dataType: string;
  readonly builtIn: true;
  readonly order: number;
  readonly visible: true;
  readonly showOnCard: boolean;
  options?: JsonValue[];
  readonly defaultValue?: JsonValue;
  readonly scope: "global";
}

const builtInFields: readonly BuiltInField[] = [
  {
    id: "fld_priority",
    yamlKey: "priority",
    name: "Priority",
    dataType: "dropdown",
    builtIn: true,
    order: 0,
    visible: true,
    showOnCard: true,
    options: ["none", "low", "medium", "high", "critical"],
    defaultValue: "none",
    scope: "global",
  },
  {
    id: "fld_type",
    yamlKey: "type",
    name: "Type",
    dataType: "dropdown",
    builtIn: true,
    order: 1,
    visible: true,
    showOnCard: true,
    options: ["task", "bug", "feature", "story", "spike"],
    defaultValue: "task",
    scope: "global",
  },
  {
    id: "fld_assignee",
    yamlKey: "assignee",
    name: "Assignee",
    dataType: "dropdown",
    builtIn: true,
    order: 2,
    visible: true,
    showOnCard: true,
    options: [],
    scope: "global",
  },
  {
    id: "fld_start",
    yamlKey: "startDate",
    name: "Start date",
    dataType: "date",
    builtIn: true,
    order: 2.5,
    visible: true,
    showOnCard: true,
    scope: "global",
  },
  {
    id: "fld_due",
    yamlKey: "dueDate",
    name: "Due date",
    dataType: "date",
    builtIn: true,
    order: 3,
    visible: true,
    showOnCard: true,
    scope: "global",
  },
  {
    id: "fld_tags",
    yamlKey: "tags",
    name: "Tags",
    dataType: "tags",
    builtIn: true,
    order: 4,
    visible: true,
    showOnCard: true,
    scope: "global",
  },
];

export function migrateBoardToV8(
  source: BoardDocument,
  tickets: readonly Ticket[],
): BoardDocument {
  if (source.version !== 6 && source.version !== 7) {
    throw new TypeError("Only Board versions 6 and 7 are migratable.");
  }
  const migrated = structuredClone(source);
  const assignees = [
    ...new Set(
      tickets
        .map((ticket) => ticket.assignee)
        .filter((assignee) => assignee !== ""),
    ),
  ].sort((left, right) => left.localeCompare(right));

  const existing = new Map(
    migrated.fieldDefinitions.map((field) => [field.yamlKey, field]),
  );
  for (const field of migrated.fieldDefinitions) {
    field.scope ??= "global";
    if (field.yamlKey === "startDate") {
      field.order = 2.5;
      field.visible = true;
      field.showOnCard = true;
    }
    if (field.yamlKey === "assignee") {
      const options = Array.isArray(field.options) ? field.options : [];
      field.options = [
        ...new Set([
          ...options.filter((item): item is string => typeof item === "string"),
          ...assignees,
        ]),
      ];
    }
  }
  for (const field of builtInFields) {
    if (!existing.has(field.yamlKey)) {
      const seeded = structuredClone(field);
      if (seeded.yamlKey === "assignee") {
        seeded.options = assignees;
      }
      migrated.fieldDefinitions.push({ ...seeded });
    }
  }

  migrated.sprints ??= [];
  migrated.ganttConfig ??= {
    scheduleMode: "field_mapping",
    startFieldYamlKey: "__created",
    endFieldYamlKey: "dueDate",
  };
  migrated.epics ??= [];
  migrated.version = 8;
  return migrated;
}

export function encodeBoardDocument(document: BoardDocument): string {
  return `${JSON.stringify(document, null, 2)}\n`;
}

