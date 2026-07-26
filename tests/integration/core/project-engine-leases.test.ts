import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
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

describe("ProjectEngine Leases", () => {
  it("rejects a live competitor and allows an audited operator force-release", async () => {
    const root = await mkdtemp(join(tmpdir(), "open-kanban-lease-"));
    roots.push(root);
    const projectRoot = join(root, "project");
    await cp(fixture, projectRoot, { recursive: true });
    let sequence = 0;
    const engine = createProjectEngine({
      recoveryStoreRoot: join(root, "recovery"),
      now: () => new Date("2026-07-25T12:00:00.000Z"),
      randomId: () => `lease-${String(++sequence).padStart(4, "0")}`,
    });
    const opened = await engine.open({ root: projectRoot });
    if (opened.status !== "opened") {
      throw new Error(`fixture did not open: ${opened.status}`);
    }

    const acquired = await engine.perform(opened.capability, {
      type: "lease.acquire",
      requestId: "req-lease-a",
      actor: {
        machineId: "machine-a",
        memberId: "mem_alex",
        sessionId: "session-a",
      },
      resource: "tickets/tkt_hello",
      ttlSeconds: 60,
    });
    expect(acquired).toMatchObject({
      status: "ok",
      revision: 1,
      data: {
        resource: "tickets/tkt_hello",
        holder: {
          machineId: "machine-a",
          memberId: "mem_alex",
          sessionId: "session-a",
        },
        acquiredAt: "2026-07-25T12:00:00.000Z",
        expiresAt: "2026-07-25T12:01:00.000Z",
        ttlSeconds: 60,
      },
      notice: { type: "lease.changed", entityId: "tickets/tkt_hello" },
    });

    const competitor = await engine.perform(opened.capability, {
      type: "lease.acquire",
      requestId: "req-lease-b",
      actor: {
        machineId: "machine-b",
        memberId: "mem_bot",
        sessionId: "session-b",
      },
      resource: "tickets/tkt_hello",
      ttlSeconds: 60,
    });
    expect(competitor).toMatchObject({
      status: "error",
      revision: 1,
      error: {
        code: "LEASE_HELD_BY_OTHER",
        retryable: true,
        details: { resource: "tickets/tkt_hello" },
      },
    });

    const forced = await engine.perform(opened.capability, {
      type: "lease.release",
      requestId: "req-lease-force",
      actor: { machineId: "machine-b", memberId: "mem_operator" },
      resource: "tickets/tkt_hello",
      force: true,
      reason: "Operator verified the previous session is gone.",
    });
    expect(forced).toMatchObject({
      status: "ok",
      revision: 2,
      data: { resource: "tickets/tkt_hello", released: true, forced: true },
    });
    await expect(
      readFile(
        join(
          projectRoot,
          ".kanban",
          "leases",
          "tickets__tkt_hello.json",
        ),
      ),
    ).rejects.toMatchObject({ code: "ENOENT" });
    const audit = await readFile(
      join(projectRoot, ".kanban", "audit.ndjson"),
      "utf8",
    );
    expect(audit).toContain('"verb":"lease.acquire"');
    expect(audit).toContain('"verb":"lease.force-release"');
    expect(audit).toContain(
      '"reason":"Operator verified the previous session is gone."',
    );
  });
});
