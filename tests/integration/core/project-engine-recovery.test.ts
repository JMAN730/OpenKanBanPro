import {
  cp,
  mkdtemp,
  readFile,
  readdir,
  rm,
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
  const root = await mkdtemp(join(tmpdir(), "open-kanban-recovery-"));
  roots.push(root);
  const projectRoot = join(root, "project");
  await cp(fixtureRoot, projectRoot, { recursive: true });
  return { projectRoot, recoveryRoot: join(root, "recovery") };
}

function makeEngine(recoveryStoreRoot: string) {
  let id = 0;
  return createProjectEngine({
    recoveryStoreRoot,
    now: () => new Date("2026-07-25T12:00:00.000Z"),
    randomId: () => `recovery-${String(++id)}`,
  });
}

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map(async (root) => {
      await rm(root, { recursive: true, force: true });
    }),
  );
});

describe("ProjectEngine Recovery Mode", () => {
  it("keeps a future Board opaque and blocks canonical mutation", async () => {
    const { projectRoot, recoveryRoot } = await setup();
    const boardPath = join(projectRoot, ".kanban", "board.json");
    const board = JSON.parse(await readFile(boardPath, "utf8"));
    board.version = 9;
    board.futurePayload = { mustSurvive: [1, null, "yes"] };
    const futureBytes = Buffer.from(`${JSON.stringify(board, null, 2)}\n`);
    await writeFile(boardPath, futureBytes);

    const engine = makeEngine(recoveryRoot);
    const opened = await engine.open({ root: projectRoot });

    expect(opened.status).toBe("recovery");
    if (opened.status !== "recovery") {
      return;
    }
    expect(opened.snapshot.mutationAllowed).toBe(false);
    expect(opened.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "BOARD_VERSION_UNSUPPORTED",
        classification: "corrupt",
        mutationAllowed: false,
      }),
    );
    const mutation = await engine.perform(opened.capability, {
      type: "ticket.create",
      requestId: "future-write",
      actor: { machineId: "machine-a" },
      ticket: {
        id: "tkt_forbidden",
        title: "Must not write",
        status: "col_todo",
      },
    });
    expect(mutation).toMatchObject({
      status: "error",
      error: { code: "PROJECT_READ_ONLY" },
    });
    expect(await readFile(boardPath)).toEqual(futureBytes);
    await expect(readdir(recoveryRoot)).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("never returns a partial normal Board for one ambiguous Ticket", async () => {
    const { projectRoot, recoveryRoot } = await setup();
    const goodPath = join(projectRoot, "tickets", "tkt_hello.md");
    const goodBytes = await readFile(goodPath);
    const badPath = join(projectRoot, "tickets", "tkt_bad.md");
    const badBytes = Buffer.from(
      "---\nid: tkt_bad\nid: duplicate\ntitle: Bad\n---\nunsafe",
    );
    await writeFile(badPath, badBytes);

    const opened = await makeEngine(recoveryRoot).open({
      root: projectRoot,
    });

    expect(opened.status).toBe("recovery");
    if (opened.status !== "recovery") {
      return;
    }
    expect(opened.snapshot.tickets).toEqual([
      expect.objectContaining({ id: "tkt_hello" }),
    ]);
    expect(opened.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "TICKET_YAML_AMBIGUOUS",
        mutationAllowed: false,
      }),
    );
    expect(await readFile(goodPath)).toEqual(goodBytes);
    expect(await readFile(badPath)).toEqual(badBytes);
  });
});
