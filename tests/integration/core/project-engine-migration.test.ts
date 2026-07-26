import {
  cp,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { createProjectEngine } from "@core/index";

const fixtureRoot = resolve(
  "outputs/compatibility-corpus/fixtures/projects/board-v6-migrate",
);
const temporaryRoots: string[] = [];

async function setup(): Promise<{
  projectRoot: string;
  recoveryRoot: string;
}> {
  const root = await mkdtemp(join(tmpdir(), "open-kanban-migration-"));
  temporaryRoots.push(root);
  const projectRoot = join(root, "project");
  await cp(fixtureRoot, projectRoot, { recursive: true });
  return { projectRoot, recoveryRoot: join(root, "private-recovery") };
}

function makeEngine(recoveryStoreRoot: string) {
  let sequence = 0;
  return createProjectEngine({
    recoveryStoreRoot,
    now: () => new Date("2026-07-25T12:00:00.000Z"),
    randomId: () => `migration-${String(++sequence).padStart(4, "0")}`,
  });
}

afterEach(async () => {
  await Promise.all(
    temporaryRoots.splice(0).map(async (root) => {
      await rm(root, { force: true, recursive: true });
    }),
  );
});

describe("ProjectEngine legacy migration", () => {
  it("backs up and atomically migrates v6 once", async () => {
    const { projectRoot, recoveryRoot } = await setup();
    const boardPath = join(projectRoot, ".kanban", "board.json");
    const before = await readFile(boardPath);
    const engine = makeEngine(recoveryRoot);

    const first = await engine.open({ root: projectRoot });

    expect(first.status).toBe("opened");
    if (first.status !== "opened") {
      return;
    }
    expect(first.snapshot.board).toMatchObject({
      version: 8,
      sprints: [],
      epics: [],
      ganttConfig: {
        scheduleMode: "field_mapping",
        startFieldYamlKey: "__created",
        endFieldYamlKey: "dueDate",
      },
    });
    expect(first.snapshot.board.fieldDefinitions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ yamlKey: "assignee", scope: "global" }),
        expect.objectContaining({
          yamlKey: "startDate",
          order: 2.5,
          showOnCard: true,
        }),
      ]),
    );
    expect(first.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "BOARD_MIGRATED_V6_TO_V8",
        classification: "repair",
        recoveryCopyId: expect.any(String),
      }),
    );

    const recoveryProjects = await readdir(recoveryRoot);
    expect(recoveryProjects).toHaveLength(1);
    const copies = await readdir(join(recoveryRoot, recoveryProjects[0]!));
    expect(copies).toHaveLength(1);
    const copyRoot = join(
      recoveryRoot,
      recoveryProjects[0]!,
      copies[0]!,
    );
    const manifest = JSON.parse(
      await readFile(join(copyRoot, "manifest.json"), "utf8"),
    );
    expect(manifest).toMatchObject({
      version: 1,
      reason: "board-migration",
      files: [
        {
          relativePath: ".kanban/board.json",
          size: before.byteLength,
          sha256: expect.stringMatching(/^sha256:[a-f0-9]{64}$/u),
        },
      ],
    });
    expect(
      await readFile(join(copyRoot, "originals", ".kanban", "board.json")),
    ).toEqual(before);

    const migratedBytes = await readFile(boardPath);
    const migratedMtime = (await stat(boardPath)).mtimeMs;
    const second = await makeEngine(recoveryRoot).open({ root: projectRoot });

    expect(second.status).toBe("opened");
    expect(await readFile(boardPath)).toEqual(migratedBytes);
    expect((await stat(boardPath)).mtimeMs).toBe(migratedMtime);
    expect(await readdir(join(recoveryRoot, recoveryProjects[0]!))).toHaveLength(
      1,
    );
  });

  it("preserves safe unknown v7 Board and Ticket fields", async () => {
    const { projectRoot, recoveryRoot } = await setup();
    const boardPath = join(projectRoot, ".kanban", "board.json");
    const ticketPath = join(projectRoot, "tickets", "tkt_legacy.md");
    const board = JSON.parse(await readFile(boardPath, "utf8"));
    board.version = 7;
    board.futureSafe = {
      enabled: true,
      nested: [null, 7, "synthetic"],
    };
    await writeFile(boardPath, `${JSON.stringify(board, null, 2)}\n`);
    const ticketSource = await readFile(ticketPath, "utf8");
    await writeFile(
      ticketPath,
      ticketSource.replace(
        "type: task",
        "type: task\nfuture_ticket_flag:\n  nested: true",
      ),
    );
    const ticketBefore = await readFile(ticketPath);

    const opened = await makeEngine(recoveryRoot).open({ root: projectRoot });

    expect(opened.status).toBe("opened");
    if (opened.status !== "opened") {
      return;
    }
    expect(opened.snapshot.board.extensions).toEqual({
      futureSafe: {
        enabled: true,
        nested: [null, 7, "synthetic"],
      },
    });
    expect(opened.snapshot.tickets[0]?.extensions).toEqual({
      future_ticket_flag: { nested: true },
    });
    expect(await readFile(ticketPath)).toEqual(ticketBefore);
    expect(JSON.parse(await readFile(boardPath, "utf8"))).toMatchObject({
      version: 8,
      futureSafe: {
        enabled: true,
        nested: [null, 7, "synthetic"],
      },
    });
  });

  it("repairs invalid statuses with one backed-up Uncategorized transaction", async () => {
    const { projectRoot, recoveryRoot } = await setup();
    const boardPath = join(projectRoot, ".kanban", "board.json");
    const board = JSON.parse(await readFile(boardPath, "utf8"));
    board.version = 8;
    board.sprints = [];
    board.epics = [];
    board.ganttConfig = {
      scheduleMode: "field_mapping",
      startFieldYamlKey: "__created",
      endFieldYamlKey: "dueDate",
    };
    await writeFile(boardPath, `${JSON.stringify(board, null, 2)}\n`);
    const ticketPath = join(projectRoot, "tickets", "tkt_legacy.md");
    const invalid = (await readFile(ticketPath, "utf8")).replace(
      "status: col_todo",
      "status: col_missing",
    );
    await writeFile(ticketPath, invalid);

    const first = await makeEngine(recoveryRoot).open({ root: projectRoot });

    expect(first.status).toBe("opened");
    if (first.status !== "opened") {
      return;
    }
    expect(first.snapshot.board.columns).toContainEqual(
      expect.objectContaining({
        id: "__uncategorized",
        name: "Uncategorized",
        order: 999,
      }),
    );
    expect(first.snapshot.tickets[0]).toMatchObject({
      id: "tkt_legacy",
      status: "__uncategorized",
    });
    expect(first.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "TICKET_STATUS_REPAIRED",
        classification: "repair",
        count: 1,
        recoveryCopyId: expect.any(String),
      }),
    );
    const projects = await readdir(recoveryRoot);
    const copies = await readdir(join(recoveryRoot, projects[0]!));
    const manifest = JSON.parse(
      await readFile(
        join(recoveryRoot, projects[0]!, copies[0]!, "manifest.json"),
        "utf8",
      ),
    );
    expect(manifest.files).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ relativePath: ".kanban/board.json" }),
        expect.objectContaining({
          relativePath: "tickets/tkt_legacy.md",
        }),
      ]),
    );
    const boardAfter = await readFile(boardPath);
    const ticketAfter = await readFile(ticketPath);

    const second = await makeEngine(recoveryRoot).open({ root: projectRoot });

    expect(second.status).toBe("opened");
    expect(await readFile(boardPath)).toEqual(boardAfter);
    expect(await readFile(ticketPath)).toEqual(ticketAfter);
    expect(await readdir(join(recoveryRoot, projects[0]!))).toHaveLength(1);
  });
});
