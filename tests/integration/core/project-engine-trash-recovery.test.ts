import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { createProjectEngine } from "@core/index";

const fixtureRoot = resolve(
  "outputs/compatibility-corpus/fixtures/projects/minimal-v8",
);
const roots: string[] = [];

async function setup(): Promise<{
  projectRoot: string;
  recoveryRoot: string;
}> {
  const root = await mkdtemp(join(tmpdir(), "open-kanban-trash-recovery-"));
  roots.push(root);
  const projectRoot = join(root, "project");
  await cp(fixtureRoot, projectRoot, { recursive: true });
  return { projectRoot, recoveryRoot: join(root, "recovery") };
}

function makeEngine(recoveryStoreRoot: string) {
  let sequence = 0;
  return createProjectEngine({
    recoveryStoreRoot,
    now: () => new Date("2026-07-25T12:00:00.000Z"),
    randomId: () => `recovery-${String(++sequence)}`,
  });
}

async function writeInterruptedJournal(
  projectRoot: string,
  ticketId: string,
  state: "prepared" | "committed" | "rolled-back",
  operation: "delete" | "restore",
): Promise<string> {
  const transactions = join(projectRoot, ".kanban", ".transactions");
  await mkdir(transactions, { recursive: true });
  const journalPath = join(
    transactions,
    `trash-${ticketId}-crash-txn.json`,
  );
  await writeFile(
    journalPath,
    `${JSON.stringify({ version: 1, state, operation, ticketId })}\n`,
    "utf8",
  );
  return journalPath;
}

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map(async (root) => {
      await rm(root, { recursive: true, force: true });
    }),
  );
});

describe("ProjectEngine trash journal recovery", () => {
  it("finishes an interrupted soft-delete whose move already became durable", async () => {
    const { projectRoot, recoveryRoot } = await setup();
    const ticketPath = join(projectRoot, "tickets", "tkt_hello.md");
    const sourceBytes = await readFile(ticketPath);
    const trashRoot = join(projectRoot, ".kanban", "trash", "tkt_hello");
    const trashedTicketPath = join(trashRoot, "tkt_hello.md");

    // Simulate a crash that happened after the ticket rename landed in the
    // trash but before the durable meta.json rename completed.
    await mkdir(trashRoot, { recursive: true });
    await rename(ticketPath, trashedTicketPath);
    await writeFile(
      join(trashRoot, ".meta.json.crash-txn.tmp"),
      `${JSON.stringify({ deletedAt: "2026-07-20T00:00:00.000Z" }, null, 2)}\n`,
      "utf8",
    );
    const journalPath = await writeInterruptedJournal(
      projectRoot,
      "tkt_hello",
      "prepared",
      "delete",
    );

    const engine = makeEngine(recoveryRoot);
    const opened = await engine.open({
      root: projectRoot,
    });

    expect(opened.status).toBe("opened");
    if (opened.status !== "opened") {
      return;
    }
    expect(opened.snapshot.tickets).toEqual([]);
    await expect(readFile(ticketPath)).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect(await readFile(trashedTicketPath)).toEqual(sourceBytes);
    expect(
      JSON.parse(await readFile(join(trashRoot, "meta.json"), "utf8")),
    ).toEqual({ deletedAt: "2026-07-20T00:00:00.000Z" });
    await expect(stat(journalPath)).rejects.toMatchObject({
      code: "ENOENT",
    });

    const restored = await engine.perform(opened.capability, {
      type: "ticket.restore",
      requestId: "req-post-recovery-restore",
      actor: { machineId: "machine-a" },
      ticketId: "tkt_hello",
    });
    expect(restored).toMatchObject({ status: "ok" });
    expect(await readFile(ticketPath)).toEqual(sourceBytes);
  });

  it("rolls back an interrupted soft-delete whose move never became durable", async () => {
    const { projectRoot, recoveryRoot } = await setup();
    const ticketPath = join(projectRoot, "tickets", "tkt_hello.md");
    const sourceBytes = await readFile(ticketPath);
    const trashRoot = join(projectRoot, ".kanban", "trash", "tkt_hello");

    // Simulate a crash right after the trash directory was created but
    // before the Ticket file itself was renamed into it.
    await mkdir(trashRoot, { recursive: true });
    const journalPath = await writeInterruptedJournal(
      projectRoot,
      "tkt_hello",
      "prepared",
      "delete",
    );

    const opened = await makeEngine(recoveryRoot).open({
      root: projectRoot,
    });

    expect(opened.status).toBe("opened");
    if (opened.status !== "opened") {
      return;
    }
    expect(opened.snapshot.tickets.map((ticket) => ticket.id)).toEqual([
      "tkt_hello",
    ]);
    expect(await readFile(ticketPath)).toEqual(sourceBytes);
    await expect(stat(trashRoot)).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(journalPath)).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("rolls back an interrupted restore whose move never became durable", async () => {
    const { projectRoot, recoveryRoot } = await setup();
    const ticketPath = join(projectRoot, "tickets", "tkt_hello.md");
    const sourceBytes = await readFile(ticketPath);
    const trashRoot = join(projectRoot, ".kanban", "trash", "tkt_hello");
    const trashedTicketPath = join(trashRoot, "tkt_hello.md");

    // Move the Ticket into the trash first (as though it had already been
    // soft-deleted earlier), then simulate a crashed restore attempt that
    // never renamed the file back out.
    await mkdir(trashRoot, { recursive: true });
    await rename(ticketPath, trashedTicketPath);
    await writeFile(
      join(trashRoot, "meta.json"),
      `${JSON.stringify({ deletedAt: "2026-07-20T00:00:00.000Z" }, null, 2)}\n`,
      "utf8",
    );
    const journalPath = await writeInterruptedJournal(
      projectRoot,
      "tkt_hello",
      "prepared",
      "restore",
    );

    const opened = await makeEngine(recoveryRoot).open({
      root: projectRoot,
    });

    expect(opened.status).toBe("opened");
    if (opened.status !== "opened") {
      return;
    }
    expect(opened.snapshot.tickets).toEqual([]);
    expect(await readFile(trashedTicketPath)).toEqual(sourceBytes);
    await expect(stat(ticketPath)).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(journalPath)).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("clears stale committed and rolled-back journal remnants without touching files", async () => {
    const { projectRoot, recoveryRoot } = await setup();
    const ticketPath = join(projectRoot, "tickets", "tkt_hello.md");
    const sourceBytes = await readFile(ticketPath);
    const committedJournal = await writeInterruptedJournal(
      projectRoot,
      "tkt_hello",
      "committed",
      "delete",
    );
    const transactions = join(projectRoot, ".kanban", ".transactions");
    const rolledBackJournal = join(
      transactions,
      "trash-tkt_ghost-other-txn.json",
    );
    await writeFile(
      rolledBackJournal,
      `${JSON.stringify({
        version: 1,
        state: "rolled-back",
        operation: "restore",
        ticketId: "tkt_ghost",
      })}\n`,
      "utf8",
    );

    const opened = await makeEngine(recoveryRoot).open({
      root: projectRoot,
    });

    expect(opened.status).toBe("opened");
    if (opened.status !== "opened") {
      return;
    }
    expect(opened.snapshot.tickets.map((ticket) => ticket.id)).toEqual([
      "tkt_hello",
    ]);
    expect(await readFile(ticketPath)).toEqual(sourceBytes);
    await expect(stat(committedJournal)).rejects.toMatchObject({
      code: "ENOENT",
    });
    await expect(stat(rolledBackJournal)).rejects.toMatchObject({
      code: "ENOENT",
    });
  });
});
