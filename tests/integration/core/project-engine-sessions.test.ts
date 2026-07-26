import { cp, mkdtemp, readFile, rm, stat } from "node:fs/promises";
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
      await rm(root, { recursive: true, force: true });
    }),
  );
});

describe("ProjectEngine Session metadata", () => {
  it("opens, touches, and closes bounded Session records atomically", async () => {
    const root = await mkdtemp(join(tmpdir(), "open-kanban-session-"));
    roots.push(root);
    const projectRoot = join(root, "project");
    await cp(fixture, projectRoot, { recursive: true });
    let sequence = 0;
    const times = [
      "2026-07-25T12:00:00.000Z",
      "2026-07-25T12:01:00.000Z",
      "2026-07-25T12:02:00.000Z",
      "2026-07-25T12:03:00.000Z",
    ];
    let clock = 0;
    const engine = createProjectEngine({
      recoveryStoreRoot: join(root, "recovery"),
      now: () => new Date(times[Math.min(clock, times.length - 1)]!),
      randomId: () => `session-${String(++sequence).padStart(4, "0")}`,
    });
    const opened = await engine.open({ root: projectRoot });
    if (opened.status !== "opened") {
      throw new Error(`fixture did not open: ${opened.status}`);
    }

    const sessionOpened = await engine.perform(opened.capability, {
      type: "session.metadata.open",
      requestId: "req-session-open",
      actor: { machineId: "machine-a", memberId: "mem_bot" },
      session: {
        sessionId: "sess_new",
        ticketId: "tkt_hello",
        kind: "ticket-bound",
        memberId: "mem_bot",
        runtimeId: "codex",
        profileId: null,
        label: "Synthetic Session",
      },
    });
    expect(sessionOpened).toMatchObject({
      status: "ok",
      revision: 1,
      data: {
        sessionId: "sess_new",
        ticketId: "tkt_hello",
        state: "open",
        pinned: false,
      },
      notice: { type: "session.updated", entityId: "sess_new" },
    });
    const sessionRoot = join(
      projectRoot,
      ".kanban",
      "sessions",
      "sess_new",
    );
    expect((await stat(join(sessionRoot, "transcript.log"))).size).toBe(0);
    expect(
      await readFile(join(sessionRoot, "events.ndjson"), "utf8"),
    ).toContain('"action":"session.opened"');

    clock = 1;
    const touched = await engine.perform(opened.capability, {
      type: "session.metadata.touch",
      requestId: "req-session-touch",
      actor: { machineId: "machine-a", memberId: "mem_bot" },
      sessionId: "sess_new",
      cols: 132,
      rows: 42,
    });
    expect(touched).toMatchObject({
      status: "ok",
      revision: 2,
      data: {
        sessionId: "sess_new",
        lastActivityAt: "2026-07-25T12:01:00.000Z",
      },
    });
    expect(
      JSON.parse(await readFile(join(sessionRoot, "state.json"), "utf8")),
    ).toMatchObject({
      sessionId: "sess_new",
      lastActivityAt: "2026-07-25T12:01:00.000Z",
      cols: 132,
      rows: 42,
    });

    clock = 2;
    const closed = await engine.perform(opened.capability, {
      type: "session.metadata.close",
      requestId: "req-session-close",
      actor: { machineId: "machine-a", memberId: "mem_bot" },
      sessionId: "sess_new",
      exitCode: 0,
      exitSignal: null,
    });
    expect(closed).toMatchObject({
      status: "ok",
      revision: 3,
      data: { sessionId: "sess_new", state: "closed" },
    });
    expect(
      JSON.parse(await readFile(join(sessionRoot, "meta.json"), "utf8")),
    ).toMatchObject({
      sessionId: "sess_new",
      state: "closed",
      closedAt: "2026-07-25T12:02:00.000Z",
      exitCode: 0,
      exitSignal: null,
    });
    expect(
      await readFile(join(sessionRoot, "events.ndjson"), "utf8"),
    ).toContain('"action":"session.closed"');
  });
});
