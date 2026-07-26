import type {
  AgentsRegistry,
  Board,
  CommentRecord,
  Member,
  ProjectSnapshot,
  Ticket,
} from "../../../../src/core/model/types";

const emptyAgents: AgentsRegistry = {
  status: "missing",
  version: null,
  runtimes: [],
  memberBindings: [],
};

export function buildBoard(overrides: Partial<Board> = {}): Board {
  return {
    version: 8,
    columns: [
      { id: "col_backlog", name: "Backlog", order: 0, extensions: {} },
      { id: "col_todo", name: "Todo", order: 1, extensions: {} },
      { id: "col_doing", name: "Doing", order: 2, extensions: {} },
      { id: "col_done", name: "Done", order: 3, extensions: {} },
    ],
    tagColors: {},
    fieldDefinitions: [],
    displaySettings: {},
    sprints: [
      {
        id: "spr_1",
        name: "Sprint One",
        startDate: "2026-07-01",
        endDate: "2026-07-14",
        color: "#3B82F6",
        created: "2026-06-28T12:00:00.000Z",
        extensions: {},
      },
    ],
    epics: [
      {
        id: "epc_platform",
        name: "Platform",
        color: "#8B5CF6",
        description: "Synthetic epic.",
        targetDate: "2026-09-01",
        icon: null,
        iconColor: null,
        created: "2026-06-01T12:00:00.000Z",
        extensions: {},
      },
    ],
    ganttConfig: {},
    extensions: {},
    ...overrides,
  };
}

export function buildTicket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: "tkt_test",
    title: "Untitled",
    status: "col_todo",
    rank: "a0",
    assignee: "",
    tags: [],
    created: "2026-07-01",
    type: "task",
    priority: "none",
    body: "",
    hash: "sha256:0000000000000000000000000000000000000000000000000000000000000",
    attachments: [],
    links: [],
    subtasks: [],
    customFields: {},
    extensions: {},
    ...overrides,
  };
}

export function buildMember(overrides: Partial<Member> = {}): Member {
  return {
    id: "mem_test",
    name: "Test Member",
    kind: "human",
    body: "",
    hash: "sha256:0000000000000000000000000000000000000000000000000000000000000",
    extensions: {},
    ...overrides,
  };
}

export function buildCommentRecord(
  overrides: Partial<CommentRecord> = {},
): CommentRecord {
  return {
    ticketId: "tkt_test",
    available: true,
    records: [],
    ...overrides,
  };
}

export function buildSnapshot(
  overrides: Partial<ProjectSnapshot> = {},
): ProjectSnapshot {
  return {
    projectId: "proj_test",
    revision: 0,
    board: buildBoard(),
    tickets: [],
    comments: [],
    activity: [],
    members: [],
    sessions: [],
    leases: [],
    conflicts: [],
    machines: [],
    agents: emptyAgents,
    diagnostics: [],
    mutationAllowed: true,
    ...overrides,
  };
}
