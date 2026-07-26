import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  ProjectCapabilityRegistry,
  type RendererIdentity,
} from "@desktop/main/project-capability-registry";

const roots: string[] = [];

async function projectRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "open-kanban-capability-"));
  roots.push(root);
  return root;
}

const owner: RendererIdentity = {
  webContentsId: 7,
  frameRoutingId: 11,
  origin: "app://open-kanban",
};

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map(async (root) => {
      await rm(root, { recursive: true, force: true });
    }),
  );
});

describe("ProjectCapabilityRegistry", () => {
  it("reveals a Project authority only to the renderer frame that opened it", async () => {
    const registry = new ProjectCapabilityRegistry();
    const nativeCapability = Object.freeze({ secret: "engine-only" });
    const root = await projectRoot();

    const publicCapability = await registry.mint(
      owner,
      root,
      nativeCapability,
    );

    expect(publicCapability).toEqual({
      token: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(JSON.stringify(publicCapability)).not.toContain(root);
    await expect(registry.resolve(publicCapability, owner)).resolves.toMatchObject({
      nativeCapability,
      canonicalRoot: root,
    });

    await expect(
      registry.resolve(publicCapability, {
        ...owner,
        frameRoutingId: owner.frameRoutingId + 1,
      }),
    ).rejects.toMatchObject({ code: "CAPABILITY_DENIED" });
  });

  it("invalidates authority when the approved root directory identity changes", async () => {
    const registry = new ProjectCapabilityRegistry();
    const root = await projectRoot();
    const capability = await registry.mint(owner, root, { id: "native" });

    await rm(root, { recursive: true });
    await expect(registry.resolve(capability, owner)).rejects.toMatchObject({
      code: "CAPABILITY_STALE",
    });
  });
});
