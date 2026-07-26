import { describe, expect, it, vi } from "vitest";

import {
  ApplicationService,
  isExtendedRendererIntent,
  type AttachmentDialogPort,
  type CoreExportsModule,
  type CoreSearchModule,
  type FileSystemPort,
} from "@desktop/main/application-service";
import { FileGrantRegistry } from "@desktop/main/file-grant-registry";
import type { RendererIdentity } from "@desktop/main/project-capability-registry";
import type {
  ProjectEngine,
  ProjectOutcome,
  ProjectSnapshot,
  Ticket,
} from "@core/model/types";

const renderer: RendererIdentity = {
  webContentsId: 3,
  frameRoutingId: 5,
  origin: "app://open-kanban",
};

const actor = { machineId: "machine-a" };

const capability = { token: "native-capability" };

function snapshot(overrides: Partial<ProjectSnapshot> = {}): ProjectSnapshot {
  return {
    projectId: "project-1",
    revision: 4,
    board: {
      version: 8,
      columns: [],
      tagColors: {},
      fieldDefinitions: [],
      displaySettings: {},
      sprints: [],
      epics: [],
      ganttConfig: {},
      extensions: {},
    },
    tickets: [
      {
        id: "tkt_1",
        title: "Fix bug",
        status: "col_todo",
        rank: "a0",
        assignee: "",
        tags: [],
        created: "2026-01-01T00:00:00.000Z",
        type: "task",
        priority: "none",
        body: "",
        hash: "sha256:ticket-1",
        attachments: [],
        links: [],
        subtasks: [],
        customFields: {},
        extensions: {},
      },
    ],
    comments: [],
    activity: [],
    members: [
      {
        id: "mem_1",
        name: "Ada",
        kind: "human",
        body: "",
        hash: "sha256:member-1",
        extensions: {},
      },
    ],
    sessions: [],
    leases: [],
    conflicts: [],
    machines: [],
    agents: { status: "missing", version: null, runtimes: [], memberBindings: [] },
    diagnostics: [],
    mutationAllowed: true,
    ...overrides,
  };
}

function engineWithSnapshot(current: ProjectSnapshot): ProjectEngine {
  return {
    open: vi.fn(),
    perform: vi.fn(async (_capability, intent): Promise<ProjectOutcome> => {
      if (intent.type === "project.snapshot") {
        return { status: "ok", revision: current.revision, data: current };
      }
      return { status: "ok", revision: current.revision, data: null };
    }),
    observe: vi.fn(async function* () {}),
  };
}

function noopDialog(): AttachmentDialogPort {
  return { selectFile: vi.fn().mockResolvedValue(undefined) };
}

function memoryFileSystem(sizes: Record<string, number> = {}): FileSystemPort & {
  writes: Array<{ path: string; data: Uint8Array }>;
} {
  const writes: Array<{ path: string; data: Uint8Array }> = [];
  return {
    writes,
    readFile: vi.fn(async () => new TextEncoder().encode("file-bytes")),
    writeFile: vi.fn(async (path: string, data: Uint8Array) => {
      writes.push({ path, data });
    }),
    statSize: vi.fn(async (path: string) => sizes[path] ?? 1_024),
  };
}

describe("ApplicationService", () => {
  it("classifies the renderer-only extended intents", () => {
    expect(isExtendedRendererIntent({ type: "search.query", query: "bug" })).toBe(
      true,
    );
    expect(
      isExtendedRendererIntent({ type: "lease.list" } as never),
    ).toBe(false);
  });

  it("passes Core-aligned perform/observe/open straight through to the engine", async () => {
    const engine = engineWithSnapshot(snapshot());
    const service = new ApplicationService({
      engine,
      fileGrants: new FileGrantRegistry(),
      attachmentDialog: noopDialog(),
    });

    await service.open({ root: "/tmp/project" });
    expect(engine.open).toHaveBeenCalledWith({ root: "/tmp/project" });

    await service.perform(capability, { type: "member.list" });
    expect(engine.perform).toHaveBeenCalledWith(capability, {
      type: "member.list",
    });

    const controller = new AbortController();
    void service.observe(capability, 0, controller.signal);
    expect(engine.observe).toHaveBeenCalledWith(capability, 0, controller.signal);
  });

  it("answers search.query using the (injected) search module over the live snapshot", async () => {
    const engine = engineWithSnapshot(snapshot());
    let indexedTickets: readonly Ticket[] = [];
    class FakeSearchIndex {
      public indexSnapshot(current: ProjectSnapshot): void {
        indexedTickets = current.tickets;
      }
      public query(query: string, limit?: number) {
        return indexedTickets
          .filter((ticket) => ticket.title.toLowerCase().includes(query))
          .slice(0, limit)
          .map((ticket) => ({
            ticketId: ticket.id,
            score: 1,
            matchedFields: ["title"],
            snippet: ticket.title,
          }));
      }
    }
    const searchModule: CoreSearchModule = FakeSearchIndex;
    const service = new ApplicationService({
      engine,
      fileGrants: new FileGrantRegistry(),
      attachmentDialog: noopDialog(),
      loadSearchModule: async () => searchModule,
    });

    const outcome = await service.performExtended(
      capability,
      { type: "search.query", query: "bug", limit: 10 },
      { actor, renderer },
    );

    expect(outcome).toEqual({
      status: "ok",
      revision: 4,
      data: {
        hits: [
          { ticketId: "tkt_1", score: 1, matchedFields: ["title"], snippet: "Fix bug" },
        ],
      },
    });
  });

  it("degrades search.query gracefully when the search module is unavailable", async () => {
    const engine = engineWithSnapshot(snapshot());
    const service = new ApplicationService({
      engine,
      fileGrants: new FileGrantRegistry(),
      attachmentDialog: noopDialog(),
      loadSearchModule: async () => {
        throw new Error("MODULE_NOT_FOUND");
      },
    });

    const outcome = await service.performExtended(
      capability,
      { type: "search.query", query: "bug" },
      { actor, renderer },
    );

    expect(outcome.status).toBe("error");
    expect((outcome as { error: { code: string } }).error.code).toBe(
      "SEARCH_UNAVAILABLE",
    );
  });

  it("exports a Ticket, writes it to the granted destination, and mints a reveal grant instead of exposing the path", async () => {
    const engine = engineWithSnapshot(snapshot());
    const fileGrants = new FileGrantRegistry();
    const destinationGrant = fileGrants.mintSaveGrant(
      renderer,
      "C:\\Exports\\ticket.md",
      "ticket-markdown",
    );
    const exportsModule: CoreExportsModule = {
      exportTicket: vi.fn(async () => "# Fix bug"),
      exportProject: vi.fn(),
      exportTeam: vi.fn(),
    };
    const fileSystem = memoryFileSystem();
    const service = new ApplicationService({
      engine,
      fileGrants,
      attachmentDialog: noopDialog(),
      fileSystem,
      loadExportsModule: async () => exportsModule,
    });

    const outcome = await service.performExtended(
      capability,
      {
        type: "ticket.export",
        requestId: "request-1",
        ticketId: "tkt_1",
        format: "md",
        destinationGrant,
      },
      { actor, renderer },
    );

    expect(exportsModule.exportTicket).toHaveBeenCalledWith(
      expect.objectContaining({ id: "tkt_1" }),
      "md",
    );
    expect(fileSystem.writes).toEqual([
      {
        path: "C:\\Exports\\ticket.md",
        data: new TextEncoder().encode("# Fix bug"),
      },
    ]);
    expect(outcome.status).toBe("ok");
    const data = (outcome as { data: { grant: { token: string } } }).data;
    expect(data.grant.token).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(outcome)).not.toContain("C:\\\\Exports");
    expect(JSON.stringify(outcome)).not.toContain("Exports");

    // The minted grant reveals the real path once, to the same renderer only.
    expect(fileGrants.consumeRevealGrant(data.grant, renderer)).toBe(
      "C:\\Exports\\ticket.md",
    );
  });

  it("rejects an export whose destination grant belongs to a different renderer", async () => {
    const engine = engineWithSnapshot(snapshot());
    const fileGrants = new FileGrantRegistry();
    const destinationGrant = fileGrants.mintSaveGrant(
      { ...renderer, webContentsId: 999 },
      "C:\\Exports\\ticket.md",
      "ticket-markdown",
    );
    const service = new ApplicationService({
      engine,
      fileGrants,
      attachmentDialog: noopDialog(),
      loadExportsModule: async () => ({
        exportTicket: vi.fn(async () => new Uint8Array()),
        exportProject: vi.fn(),
        exportTeam: vi.fn(),
      }),
    });

    const outcome = await service.performExtended(
      capability,
      {
        type: "ticket.export",
        requestId: "request-1",
        ticketId: "tkt_1",
        format: "md",
        destinationGrant,
      },
      { actor, renderer },
    );

    expect(outcome.status).toBe("error");
    expect((outcome as { error: { code: string } }).error.code).toBe(
      "EXPORT_DESTINATION_INVALID",
    );
  });

  it("reads a dialog-selected attachment under the size limit and forwards it as attachment.add", async () => {
    const engine = engineWithSnapshot(snapshot());
    const fileSystem = memoryFileSystem({ "/tmp/pick.png": 2_048 });
    const dialog: AttachmentDialogPort = {
      selectFile: vi.fn().mockResolvedValue({
        path: "/tmp/pick.png",
        filename: "pick.png",
        mimeType: "image/png",
      }),
    };
    const service = new ApplicationService({
      engine,
      fileGrants: new FileGrantRegistry(),
      attachmentDialog: dialog,
      fileSystem,
      maxAttachmentBytes: 1024 * 1024,
    });

    await service.performExtended(
      capability,
      {
        type: "attachment.selectAndAttach",
        requestId: "request-2",
        ticketId: "tkt_1",
        expectedHash: "sha256:ticket-1",
      },
      { actor, renderer },
    );

    expect(engine.perform).toHaveBeenCalledWith(
      capability,
      expect.objectContaining({
        type: "attachment.add",
        requestId: "request-2",
        actor,
        ticketId: "tkt_1",
        expectedHash: "sha256:ticket-1",
        filename: "pick.png",
        mimeType: "image/png",
        content: new TextEncoder().encode("file-bytes"),
      }),
    );
    const [, forwardedIntent] = vi.mocked(engine.perform).mock.calls[0]!;
    expect((forwardedIntent as { attachmentId: string }).attachmentId).toMatch(
      /^[a-f0-9]{32}$/,
    );
  });

  it("does not attach anything when the attachment dialog is cancelled", async () => {
    const engine = engineWithSnapshot(snapshot());
    const service = new ApplicationService({
      engine,
      fileGrants: new FileGrantRegistry(),
      attachmentDialog: noopDialog(),
    });

    const outcome = await service.performExtended(
      capability,
      {
        type: "attachment.selectAndAttach",
        requestId: "request-3",
        ticketId: "tkt_1",
        expectedHash: "sha256:ticket-1",
      },
      { actor, renderer },
    );

    expect(outcome.status).toBe("error");
    expect((outcome as { error: { code: string } }).error.code).toBe(
      "ATTACHMENT_SELECTION_CANCELLED",
    );
    expect(engine.perform).not.toHaveBeenCalledWith(
      capability,
      expect.objectContaining({ type: "attachment.add" }),
    );
  });

  it("rejects an oversized attachment before reading its bytes", async () => {
    const engine = engineWithSnapshot(snapshot());
    const fileSystem = memoryFileSystem({ "/tmp/huge.bin": 5 * 1024 * 1024 });
    const dialog: AttachmentDialogPort = {
      selectFile: vi.fn().mockResolvedValue({
        path: "/tmp/huge.bin",
        filename: "huge.bin",
        mimeType: "application/octet-stream",
      }),
    };
    const service = new ApplicationService({
      engine,
      fileGrants: new FileGrantRegistry(),
      attachmentDialog: dialog,
      fileSystem,
      maxAttachmentBytes: 1024 * 1024,
    });

    const outcome = await service.performExtended(
      capability,
      {
        type: "attachment.selectAndAttach",
        requestId: "request-4",
        ticketId: "tkt_1",
        expectedHash: "sha256:ticket-1",
      },
      { actor, renderer },
    );

    expect(outcome.status).toBe("error");
    expect((outcome as { error: { code: string } }).error.code).toBe(
      "ATTACHMENT_SIZE_LIMIT",
    );
    expect(fileSystem.readFile).not.toHaveBeenCalled();
  });
});
