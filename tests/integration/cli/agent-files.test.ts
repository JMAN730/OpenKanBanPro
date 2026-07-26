import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { AgentInstructionFiles } from "../../../src/cli/agent-files";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map(async (root) => {
      await rm(root, { recursive: true, force: true });
    }),
  );
});

describe("AgentInstructionFiles", () => {
  it("refuses authored collisions without changing any file", async () => {
    const root = await mkdtemp(join(tmpdir(), "open-kanban-agents-"));
    roots.push(root);
    await mkdir(join(root, ".kanban"));
    await writeFile(join(root, ".kanban", "board.json"), '{"version":8}');
    await writeFile(join(root, "AGENTS.md"), "# Authored rules\n");
    const files = new AgentInstructionFiles();

    await expect(files.initialize(root, true)).rejects.toMatchObject({
      code: "AUTHORED_FILE_COLLISION",
    });
    await expect(readFile(join(root, "AGENTS.md"), "utf8")).resolves.toBe(
      "# Authored rules\n",
    );
  });

  it("creates a complete marked instruction set only after preflight succeeds", async () => {
    const root = await mkdtemp(join(tmpdir(), "open-kanban-agents-"));
    roots.push(root);
    await mkdir(join(root, ".kanban"));
    await writeFile(join(root, ".kanban", "board.json"), '{"version":8}');
    const files = new AgentInstructionFiles();

    await expect(files.initialize(root, false)).resolves.toMatchObject({
      created: ["AGENTS.md", "CLAUDE.md", ".github/copilot-instructions.md"],
    });
    expect(await readFile(join(root, "AGENTS.md"), "utf8")).toMatch(
      /^<!-- generated-by: open-kanban -->/,
    );
  });
});
