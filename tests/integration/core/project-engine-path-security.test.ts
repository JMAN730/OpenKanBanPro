import {
  cp,
  mkdtemp,
  readFile,
  rm,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { createProjectEngine } from "@core/index";

const fixture = resolve(
  "outputs/compatibility-corpus/fixtures/projects/minimal-v8",
);
const roots: string[] = [];

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map(async (root) => {
      await rm(root, { force: true, recursive: true });
    }),
  );
});

describe("ProjectEngine authoritative path security", () => {
  it("enters Recovery Mode instead of following a Ticket symlink or junction", async (context) => {
    const root = await mkdtemp(join(tmpdir(), "open-kanban-symlink-"));
    roots.push(root);
    const projectRoot = join(root, "project");
    const outside = join(root, "outside");
    await cp(fixture, projectRoot, { recursive: true });
    await cp(join(projectRoot, "tickets"), outside, { recursive: true });
    await rm(join(projectRoot, "tickets"), { recursive: true });
    try {
      await symlink(
        outside,
        join(projectRoot, "tickets"),
        process.platform === "win32" ? "junction" : "dir",
      );
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        (error.code === "EPERM" || error.code === "EACCES")
      ) {
        context.skip();
        return;
      }
      throw error;
    }
    const outsideTicket = join(outside, "tkt_hello.md");
    const before = await readFile(outsideTicket);
    const engine = createProjectEngine({
      recoveryStoreRoot: join(root, "recovery"),
      now: () => new Date("2026-07-25T12:00:00.000Z"),
      randomId: () => "path-security",
    });

    const opened = await engine.open({ root: projectRoot });

    expect(opened.status).toBe("recovery");
    expect(opened.diagnostics).toContainEqual(
      expect.objectContaining({
        classification: "security",
        mutationAllowed: false,
      }),
    );
    expect(await readFile(outsideTicket)).toEqual(before);
  });
});
