import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  assertSafeBasename,
  resolveContainedExistingPath,
  resolveContainedNewPath,
} from "@desktop/main/path-security";

const roots: string[] = [];

async function temporaryRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "open-kanban-path-"));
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

describe("Project path confinement", () => {
  it("resolves an ordinary existing Project descendant", async () => {
    const root = await temporaryRoot();
    await mkdir(join(root, "attachments", "tkt_1"), { recursive: true });
    await writeFile(join(root, "attachments", "tkt_1", "proof.txt"), "ok");

    await expect(
      resolveContainedExistingPath(root, [
        "attachments",
        "tkt_1",
        "proof.txt",
      ]),
    ).resolves.toBe(join(root, "attachments", "tkt_1", "proof.txt"));
  });

  it("rejects traversal, absolute segments, and unsafe Windows aliases", async () => {
    const root = await temporaryRoot();

    await expect(
      resolveContainedNewPath(root, ["attachments", "..", "secret.txt"]),
    ).rejects.toMatchObject({ code: "UNSAFE_PATH_SEGMENT" });
    await expect(
      resolveContainedNewPath(root, ["C:\\Windows\\win.ini"]),
    ).rejects.toMatchObject({ code: "UNSAFE_PATH_SEGMENT" });
    expect(() => assertSafeBasename("CON.txt")).toThrowError(
      expect.objectContaining({ code: "UNSAFE_PATH_SEGMENT" }),
    );
  });

  it("never follows a symlink in an authoritative Project path", async () => {
    const root = await temporaryRoot();
    const outside = await temporaryRoot();
    await writeFile(join(outside, "secret.txt"), "secret");
    await mkdir(join(root, "attachments"), { recursive: true });
    await symlink(outside, join(root, "attachments", "escape"), "junction");

    await expect(
      resolveContainedExistingPath(root, [
        "attachments",
        "escape",
        "secret.txt",
      ]),
    ).rejects.toMatchObject({ code: "SYMLINK_FORBIDDEN" });
  });
});
