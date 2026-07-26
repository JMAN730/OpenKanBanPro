import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { discoverRecoverableSessions } from "@desktop/main/session-recovery";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map(async (root) => {
      await rm(root, { recursive: true, force: true });
    }),
  );
});

describe("Session recovery", () => {
  it("offers only open Sessions whose Lease is no longer live", async () => {
    const root = await mkdtemp(join(tmpdir(), "open-kanban-recovery-"));
    roots.push(root);
    const sessions = join(root, ".kanban", "sessions");
    await mkdir(join(sessions, "orphan"), { recursive: true });
    await mkdir(join(sessions, "still-live"), { recursive: true });
    const meta = {
      protocolVersion: 1,
      state: "open",
      ticketId: "tkt_1",
      memberId: "mem_1",
      runtimeId: "codex",
      lastActiveAt: "2026-07-25T10:00:00.000Z",
    };
    await writeFile(
      join(sessions, "orphan", "meta.json"),
      JSON.stringify({ ...meta, sessionId: "orphan" }),
    );
    await writeFile(
      join(sessions, "still-live", "meta.json"),
      JSON.stringify({ ...meta, sessionId: "still-live" }),
    );

    const hasLiveLease = vi.fn(async (sessionId: string) => {
      return sessionId === "still-live";
    });
    await expect(
      discoverRecoverableSessions(
        { projectId: "project-id", canonicalRoot: root },
        { hasLiveLease },
      ),
    ).resolves.toEqual([
      {
        sessionId: "orphan",
        ticketId: "tkt_1",
        memberId: "mem_1",
        runtimeId: "codex",
        lastActiveAt: "2026-07-25T10:00:00.000Z",
      },
    ]);
  });
});
