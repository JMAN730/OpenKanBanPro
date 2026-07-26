import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { resolveAppResource } from "@desktop/main/app-protocol";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map(async (root) => {
      await rm(root, { recursive: true, force: true });
    }),
  );
});

describe("app:// protocol", () => {
  it("serves only ordinary files below the packaged renderer root", async () => {
    const root = await mkdtemp(join(tmpdir(), "open-kanban-app-protocol-"));
    roots.push(root);
    await mkdir(join(root, "assets"));
    await writeFile(join(root, "index.html"), "<!doctype html>");
    await writeFile(join(root, "assets", "app.js"), "export {}");

    await expect(
      resolveAppResource(root, "app://open-kanban/assets/app.js"),
    ).resolves.toBe(join(root, "assets", "app.js"));
    await expect(
      resolveAppResource(root, "app://open-kanban/%2e%2e/secret.txt"),
    ).rejects.toThrow();
    await expect(
      resolveAppResource(root, "app://attacker/index.html"),
    ).rejects.toThrow();
  });

  it("does not follow linked packaged resources", async () => {
    const root = await mkdtemp(join(tmpdir(), "open-kanban-app-protocol-"));
    const outside = await mkdtemp(join(tmpdir(), "open-kanban-outside-"));
    roots.push(root, outside);
    await writeFile(join(outside, "secret.txt"), "secret");
    await symlink(outside, join(root, "linked"), "junction");

    await expect(
      resolveAppResource(root, "app://open-kanban/linked/secret.txt"),
    ).rejects.toMatchObject({ code: "SYMLINK_FORBIDDEN" });
  });
});
