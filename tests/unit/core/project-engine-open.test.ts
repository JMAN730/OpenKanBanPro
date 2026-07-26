import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { createProjectEngine } from "@core/index";

const corpusRoot = resolve(
  "outputs/compatibility-corpus/fixtures/projects",
);
const temporaryRoots: string[] = [];

async function copyFixture(name: string): Promise<{
  projectRoot: string;
  recoveryRoot: string;
}> {
  const root = await mkdtemp(join(tmpdir(), "open-kanban-core-"));
  temporaryRoots.push(root);

  const projectRoot = join(root, "project");
  const recoveryRoot = join(root, "private-recovery");
  await cp(join(corpusRoot, name), projectRoot, { recursive: true });

  return { projectRoot, recoveryRoot };
}

afterEach(async () => {
  await Promise.all(
    temporaryRoots.splice(0).map(async (root) => {
      await rm(root, { force: true, recursive: true });
    }),
  );
});

describe("ProjectEngine.open", () => {
  it("opens a complete v8 Project and exposes no filesystem authority", async () => {
    const { projectRoot, recoveryRoot } = await copyFixture("minimal-v8");
    const engine = createProjectEngine({
      now: () => new Date("2026-07-25T12:00:00.000Z"),
      recoveryStoreRoot: recoveryRoot,
    });

    const opened = await engine.open({ root: projectRoot });

    expect(opened.status).toBe("opened");
    if (opened.status !== "opened") {
      return;
    }

    expect(opened.snapshot.board.version).toBe(8);
    expect(opened.snapshot.tickets).toHaveLength(1);
    expect(opened.snapshot.tickets[0]).toMatchObject({
      id: "tkt_hello",
      title: "Hello corpus",
      status: "col_todo",
      priority: "medium",
    });
    expect(opened.diagnostics).toEqual([]);
    expect(Object.keys(opened.capability)).toEqual(["token"]);
    expect(JSON.stringify(opened.capability)).not.toContain(projectRoot);

    const queried = await engine.perform(opened.capability, {
      type: "project.snapshot",
    });
    expect(queried).toMatchObject({
      status: "ok",
      revision: 0,
      data: {
        board: { version: 8 },
        tickets: [{ id: "tkt_hello" }],
      },
    });
  });

  it("refuses a project root that is not a directory", async () => {
    const root = await mkdtemp(join(tmpdir(), "open-kanban-refused-"));
    temporaryRoots.push(root);
    const filePath = join(root, "not-a-project.txt");
    await writeFile(filePath, "not a kanban root\n");

    const engine = createProjectEngine({
      now: () => new Date("2026-07-25T12:00:00.000Z"),
      recoveryStoreRoot: join(root, "private-recovery"),
    });

    const opened = await engine.open({ root: filePath });

    expect(opened.status).toBe("refused");
    if (opened.status !== "refused") {
      return;
    }
    expect(opened.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "PROJECT_ROOT_REFUSED",
        classification: "security",
        mutationAllowed: false,
      }),
    );
  });
});
