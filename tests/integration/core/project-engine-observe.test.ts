import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { createProjectEngine } from "@core/index";

const fixture = resolve(
  "outputs/compatibility-corpus/fixtures/projects/minimal-v8",
);
const roots: string[] = [];

async function setup() {
  const root = await mkdtemp(join(tmpdir(), "open-kanban-observe-"));
  roots.push(root);
  const projectRoot = join(root, "project");
  await cp(fixture, projectRoot, { recursive: true });
  let sequence = 0;
  const engine = createProjectEngine({
    recoveryStoreRoot: join(root, "recovery"),
    now: () => new Date("2026-07-25T12:00:00.000Z"),
    randomId: () => `observe-${String(++sequence).padStart(4, "0")}`,
  });
  const opened = await engine.open({ root: projectRoot });
  if (opened.status !== "opened") {
    throw new Error(`fixture did not open: ${opened.status}`);
  }
  return { engine, opened, projectRoot };
}

async function within<T>(promise: Promise<T>): Promise<T> {
  return await Promise.race([
    promise,
    new Promise<never>((_resolve, reject) => {
      setTimeout(() => {
        reject(new Error("observer timed out"));
      }, 5_000);
    }),
  ]);
}

// The platform watcher attaches its native handles asynchronously; a write
// issued the instant `observe()` is called can race ahead of that setup,
// especially for a path with no prior watched sibling. A short pause after
// requesting the iterator lets watcher startup finish before we mutate.
async function waitForWatcherStartup(): Promise<void> {
  await new Promise((resolveTimer) => {
    setTimeout(resolveTimer, 300);
  });
}

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map(async (root) => {
      await rm(root, { recursive: true, force: true });
    }),
  );
});

describe("ProjectEngine.observe", () => {
  it("publishes one semantic notice after a durable self-write", async () => {
    const { engine, opened } = await setup();
    const abort = new AbortController();
    const observed = engine.observe(opened.capability, 0, abort.signal);
    const iterator = observed[Symbol.asyncIterator]();
    const next = iterator.next();

    const mutation = await engine.perform(opened.capability, {
      type: "ticket.create",
      requestId: "req-observed-create",
      actor: { machineId: "machine-a" },
      ticket: {
        id: "tkt_observed",
        title: "Observed",
        status: "col_todo",
      },
    });
    expect(mutation.status).toBe("ok");

    await expect(within(next)).resolves.toMatchObject({
      done: false,
      value: {
        revision: 1,
        type: "ticket.created",
        entityId: "tkt_observed",
      },
    });
    abort.abort();
    await expect(within(iterator.next())).resolves.toEqual({
      done: true,
      value: undefined,
    });
  });

  it("normalizes an external Ticket edit into a safe revisioned notice", async () => {
    const { engine, opened, projectRoot } = await setup();
    const abort = new AbortController();
    const observed = engine.observe(opened.capability, 0, abort.signal);
    const iterator = observed[Symbol.asyncIterator]();
    const next = iterator.next();
    const ticketPath = join(projectRoot, "tickets", "tkt_hello.md");
    const source = await readFile(ticketPath, "utf8");
    await writeFile(
      ticketPath,
      source.replace("title: Hello corpus", "title: Externally edited"),
    );

    const notice = await within(next);
    expect(notice).toMatchObject({
      done: false,
      value: {
        revision: 1,
        type: "project.external-change",
        entityId: "tkt_hello",
      },
    });
    expect(JSON.stringify(notice)).not.toContain(projectRoot);
    const queried = await engine.perform(opened.capability, {
      type: "project.snapshot",
    });
    expect(queried).toMatchObject({
      status: "ok",
      revision: 1,
      data: {
        tickets: [
          expect.objectContaining({
            id: "tkt_hello",
            title: "Externally edited",
          }),
        ],
      },
    });
    abort.abort();
  });

  it("normalizes an external Member edit into a safe revisioned notice", async () => {
    const { engine, opened, projectRoot } = await setup();
    const abort = new AbortController();
    const observed = engine.observe(opened.capability, 0, abort.signal);
    const iterator = observed[Symbol.asyncIterator]();
    const next = iterator.next();
    await waitForWatcherStartup();
    const membersDir = join(projectRoot, ".kanban", "team", "members");
    await mkdir(membersDir, { recursive: true });
    await writeFile(
      join(membersDir, "mem_new.md"),
      "---\nid: mem_new\nname: New Member\nkind: human\n---\n\nDossier.",
    );

    const notice = await within(next);
    expect(notice).toMatchObject({
      done: false,
      value: {
        revision: 1,
        type: "project.external-change",
        entityId: "mem_new",
      },
    });
    const queried = await engine.perform(opened.capability, {
      type: "member.list",
    });
    expect(queried).toMatchObject({
      status: "ok",
      data: [expect.objectContaining({ id: "mem_new", kind: "human" })],
    });
    abort.abort();
  });

  it("normalizes an external Session metadata edit into a safe revisioned notice", async () => {
    const { engine, opened, projectRoot } = await setup();
    const abort = new AbortController();
    const observed = engine.observe(opened.capability, 0, abort.signal);
    const iterator = observed[Symbol.asyncIterator]();
    const next = iterator.next();
    await waitForWatcherStartup();
    const sessionDir = join(projectRoot, ".kanban", "sessions", "sess_ext");
    await mkdir(sessionDir, { recursive: true });
    await writeFile(
      join(sessionDir, "meta.json"),
      `${JSON.stringify({
        protocolVersion: 1,
        sessionId: "sess_ext",
        ticketId: null,
        kind: "agent-shell",
        memberId: null,
        runtimeId: null,
        lastActivityAt: "2026-07-25T12:00:00.000Z",
        state: "open",
        pinned: false,
      })}\n`,
    );

    const notice = await within(next);
    expect(notice).toMatchObject({
      done: false,
      value: {
        revision: 1,
        type: "project.external-change",
        entityId: "sess_ext",
      },
    });
    const queried = await engine.perform(opened.capability, {
      type: "session.list",
    });
    expect(queried).toMatchObject({
      status: "ok",
      data: [expect.objectContaining({ sessionId: "sess_ext" })],
    });
    abort.abort();
  });

  it("normalizes an external Lease edit into a safe revisioned notice", async () => {
    const { engine, opened, projectRoot } = await setup();
    const abort = new AbortController();
    const observed = engine.observe(opened.capability, 0, abort.signal);
    const iterator = observed[Symbol.asyncIterator]();
    const next = iterator.next();
    await waitForWatcherStartup();
    const leasesDir = join(projectRoot, ".kanban", "leases");
    await mkdir(leasesDir, { recursive: true });
    await writeFile(
      join(leasesDir, "tickets__tkt_hello.json"),
      `${JSON.stringify({
        resource: "tickets/tkt_hello",
        holder: { machineId: "machine-external" },
        acquiredAt: "2026-07-25T12:00:00.000Z",
        expiresAt: "2026-07-25T12:01:00.000Z",
        ttlSeconds: 60,
      })}\n`,
    );

    const notice = await within(next);
    expect(notice).toMatchObject({
      done: false,
      value: {
        revision: 1,
        type: "project.external-change",
        entityId: "tickets/tkt_hello",
      },
    });
    const queried = await engine.perform(opened.capability, {
      type: "lease.list",
    });
    expect(queried).toMatchObject({
      status: "ok",
      data: [expect.objectContaining({ resource: "tickets/tkt_hello" })],
    });
    abort.abort();
  });

  it("normalizes an external agents.yaml edit into a safe revisioned notice", async () => {
    const { engine, opened, projectRoot } = await setup();
    const abort = new AbortController();
    const observed = engine.observe(opened.capability, 0, abort.signal);
    const iterator = observed[Symbol.asyncIterator]();
    const next = iterator.next();
    await waitForWatcherStartup();
    await writeFile(
      join(projectRoot, ".kanban", "agents.yaml"),
      "version: 1\ntier1Recognised: []\ntier2Frameworks: []\ntier3Custom: []\nmemberBindings: []\n",
    );

    const notice = await within(next);
    expect(notice).toMatchObject({
      done: false,
      value: {
        revision: 1,
        type: "project.external-change",
        entityId: "agents",
      },
    });
    const queried = await engine.perform(opened.capability, {
      type: "agents.list",
    });
    expect(queried).toMatchObject({
      status: "ok",
      data: { status: "available", version: 1 },
    });
    abort.abort();
  });
});
