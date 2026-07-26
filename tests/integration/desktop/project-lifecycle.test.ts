import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  SecureProjectLifecycle,
  initializeProjectDirectory,
} from "@desktop/main/project-lifecycle";

const roots: string[] = [];

async function temporaryRoot(prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix));
  roots.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map(async (root) => {
      await rm(root, { recursive: true, force: true });
    }),
  );
});

describe("SecureProjectLifecycle", () => {
  it("creates a Project below a dialog-selected parent and atomically initializes v8 data", async () => {
    const parent = await temporaryRoot("open-kanban-parent-");
    const userData = await temporaryRoot("open-kanban-user-data-");
    const lifecycle = new SecureProjectLifecycle({
      selectParent: vi.fn().mockResolvedValue(parent),
      userDataRoot: userData,
      initializer: initializeProjectDirectory,
    });

    const root = await lifecycle.create("Roadmap");
    expect(root).toBe(join(parent, "Roadmap"));
    const board = JSON.parse(
      await readFile(join(root ?? "", ".kanban", "board.json"), "utf8"),
    ) as { version: number; metadata: { name: string } };
    expect(board).toMatchObject({
      version: 8,
      metadata: { name: "Roadmap" },
    });
  });

  it("refuses an existing destination without changing its authored files", async () => {
    const parent = await temporaryRoot("open-kanban-parent-");
    const userData = await temporaryRoot("open-kanban-user-data-");
    await mkdir(join(parent, "Existing"));
    await writeFile(join(parent, "Existing", "authored.txt"), "keep");
    const lifecycle = new SecureProjectLifecycle({
      selectParent: vi.fn().mockResolvedValue(parent),
      userDataRoot: userData,
      initializer: initializeProjectDirectory,
    });

    await expect(lifecycle.create("Existing")).rejects.toMatchObject({
      code: "PROJECT_TARGET_EXISTS",
    });
    await expect(
      readFile(join(parent, "Existing", "authored.txt"), "utf8"),
    ).resolves.toBe("keep");
  });

  it("keeps quick-start Projects under application-controlled user data", async () => {
    const parent = await temporaryRoot("open-kanban-parent-");
    const userData = await temporaryRoot("open-kanban-user-data-");
    const lifecycle = new SecureProjectLifecycle({
      selectParent: vi.fn().mockResolvedValue(parent),
      userDataRoot: userData,
      initializer: initializeProjectDirectory,
    });

    const quickStart = await lifecycle.quickStart();
    expect(quickStart.startsWith(userData)).toBe(true);
    const board = JSON.parse(
      await readFile(join(quickStart, ".kanban", "board.json"), "utf8"),
    ) as { metadata: { isQuickStart: boolean } };
    expect(board.metadata.isQuickStart).toBe(true);
  });
});
