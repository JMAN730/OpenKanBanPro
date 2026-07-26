import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { createProjectEngine } from "@core/index";
import type {
  ProjectCapability,
  ProjectEngine,
  ProjectSnapshot,
} from "@core/index";

const fixtureRoot = resolve(
  "outputs/compatibility-corpus/fixtures/projects/minimal-v8",
);
const projectsRoot = resolve(
  "outputs/compatibility-corpus/fixtures/projects",
);
const roots: string[] = [];

async function openedFixture(fixture = "minimal-v8"): Promise<{
  engine: ProjectEngine;
  capability: ProjectCapability;
  projectRoot: string;
  snapshot: ProjectSnapshot;
}> {
  const root = await mkdtemp(join(tmpdir(), "open-kanban-mutation-"));
  roots.push(root);
  const projectRoot = join(root, "project");
  await cp(
    fixture === "minimal-v8" ? fixtureRoot : join(projectsRoot, fixture),
    projectRoot,
    { recursive: true },
  );
  let sequence = 0;
  const engine = createProjectEngine({
    recoveryStoreRoot: join(root, "recovery"),
    now: () => new Date("2026-07-25T12:00:00.000Z"),
    randomId: () => `mutation-${String(++sequence).padStart(4, "0")}`,
    maxNewAttachmentBytes: 8,
  });
  const opened = await engine.open({ root: projectRoot });
  if (opened.status !== "opened") {
    throw new Error(`fixture did not open: ${opened.status}`);
  }
  return {
    engine,
    capability: opened.capability,
    projectRoot,
    snapshot: opened.snapshot,
  };
}

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map(async (root) => {
      await rm(root, { recursive: true, force: true });
    }),
  );
});

describe("ProjectEngine mutations", () => {
  it("creates a Ticket durably and deduplicates the request ID", async () => {
    const { engine, capability, projectRoot } = await openedFixture();
    const intent = {
      type: "ticket.create" as const,
      requestId: "req-create-1",
      actor: { machineId: "machine-a", memberId: "mem_alex" },
      ticket: {
        id: "tkt_new",
        title: "Fresh work",
        status: "col_backlog",
      },
    };

    const first = await engine.perform(capability, intent);
    const duplicate = await engine.perform(capability, intent);

    expect(first).toMatchObject({
      status: "ok",
      revision: 1,
      data: {
        id: "tkt_new",
        title: "Fresh work",
        status: "col_backlog",
        priority: "none",
        type: "task",
      },
      notice: {
        revision: 1,
        type: "ticket.created",
        entityId: "tkt_new",
      },
    });
    expect(duplicate).toEqual(first);
    const queried = await engine.perform(capability, {
      type: "project.snapshot",
    });
    expect(queried).toMatchObject({
      status: "ok",
      revision: 1,
      data: {
        tickets: expect.arrayContaining([
          expect.objectContaining({ id: "tkt_new" }),
        ]),
      },
    });
    const persisted = await readFile(
      join(projectRoot, "tickets", "tkt_new.md"),
      "utf8",
    );
    expect(persisted).toContain("id: tkt_new");
    expect(persisted).toContain("title: Fresh work");
    expect(persisted).toContain("created: 2026-07-25");
    const audit = await readFile(
      join(projectRoot, ".kanban", "audit.ndjson"),
      "utf8",
    );
    expect(audit.trim().split("\n")).toHaveLength(1);
    expect(audit).toContain('"verb":"ticket.create"');
    expect(audit).not.toContain("Fresh work");
  });

  it("updates with optimistic concurrency and preserves a stale writer as a Conflict", async () => {
    const { engine, capability, projectRoot, snapshot } =
      await openedFixture();
    const original = snapshot.tickets[0]!;

    const updated = await engine.perform(capability, {
      type: "ticket.update",
      requestId: "req-update-1",
      actor: { machineId: "machine-a", memberId: "mem_alex" },
      ticketId: original.id,
      expectedHash: original.hash,
      patch: {
        title: "Updated safely",
        body: "Private synthetic body.",
        priority: "critical",
      },
    });

    expect(updated).toMatchObject({
      status: "ok",
      revision: 1,
      data: {
        id: "tkt_hello",
        title: "Updated safely",
        body: "Private synthetic body.",
        priority: "critical",
        hash: expect.not.stringMatching(original.hash),
      },
      notice: { type: "ticket.updated", entityId: "tkt_hello" },
    });
    const afterUpdate = await readFile(
      join(projectRoot, "tickets", "tkt_hello.md"),
      "utf8",
    );

    const stale = await engine.perform(capability, {
      type: "ticket.update",
      requestId: "req-update-stale",
      actor: { machineId: "machine-b", memberId: "mem_bot" },
      ticketId: original.id,
      expectedHash: original.hash,
      patch: { title: "Stale writer" },
    });

    expect(stale).toMatchObject({
      status: "conflict",
      revision: 2,
      error: {
        code: "TICKET_STALE_WRITE",
        retryable: false,
        details: { ticketId: "tkt_hello" },
      },
      data: { conflictId: expect.any(String) },
    });
    expect(await readFile(join(projectRoot, "tickets", "tkt_hello.md"), "utf8"))
      .toBe(afterUpdate);
    const queried = await engine.perform(capability, {
      type: "project.snapshot",
    });
    expect(queried).toMatchObject({
      status: "ok",
      revision: 2,
      data: {
        tickets: [
          expect.objectContaining({
            id: "tkt_hello",
            title: "Updated safely",
          }),
        ],
        conflicts: [
          expect.objectContaining({ ticketId: "tkt_hello" }),
        ],
      },
    });
    const conflictId =
      stale.status === "conflict" ? stale.data.conflictId : "not-created";
    const conflict = await readFile(
      join(projectRoot, ".kanban", "conflicts", `${conflictId}.md`),
      "utf8",
    );
    expect(conflict).toContain("Updated safely");
    expect(conflict).toContain("Stale writer");
    expect(conflict).toContain(original.hash);

    const currentSnapshot =
      queried.status === "ok"
        ? (queried.data as ProjectSnapshot)
        : snapshot;
    const currentTicket = currentSnapshot.tickets[0]!;
    const resolved = await engine.perform(capability, {
      type: "conflict.resolve",
      requestId: "req-resolve-conflict",
      actor: { machineId: "machine-a", memberId: "mem_alex" },
      conflictId,
      strategy: "rejected",
      expectedTicketHash: currentTicket.hash,
    });
    expect(resolved).toMatchObject({
      status: "ok",
      revision: 3,
      data: {
        conflictId,
        strategy: "rejected",
        ticket: { id: "tkt_hello", title: "Stale writer" },
      },
      notice: { type: "conflict.resolved", entityId: conflictId },
    });
    await expect(
      readFile(
        join(projectRoot, ".kanban", "conflicts", `${conflictId}.md`),
      ),
    ).rejects.toMatchObject({ code: "ENOENT" });
    expect(
      await readFile(
        join(
          projectRoot,
          ".kanban",
          "conflicts",
          "archive",
          `${conflictId}.md`,
        ),
        "utf8",
      ),
    ).toContain("resolution: rejected");
  });

  it("adds and removes reciprocal links as one logical transaction", async () => {
    const { engine, capability, projectRoot, snapshot } =
      await openedFixture("full-surface");
    const alpha = snapshot.tickets.find((ticket) => ticket.id === "tkt_alpha")!;
    const beta = snapshot.tickets.find((ticket) => ticket.id === "tkt_beta")!;

    const added = await engine.perform(capability, {
      type: "ticket.link.add",
      requestId: "req-link-add",
      actor: { machineId: "machine-a", memberId: "mem_alex" },
      from: "tkt_alpha",
      to: "tkt_beta",
      linkType: "relates_to",
      expectedFromHash: alpha.hash,
      expectedToHash: beta.hash,
    });

    expect(added).toMatchObject({
      status: "ok",
      revision: 1,
      data: {
        from: {
          id: "tkt_alpha",
          links: expect.arrayContaining([
            { targetId: "tkt_beta", type: "relates_to" },
          ]),
        },
        to: {
          id: "tkt_beta",
          links: expect.arrayContaining([
            {
              targetId: "tkt_alpha",
              type: "relates_to",
              isInverse: true,
            },
          ]),
        },
      },
      notice: { type: "ticket.links-changed", entityId: "tkt_alpha" },
    });
    if (added.status !== "ok") {
      return;
    }
    const linked = added.data as { from: { hash: string }; to: { hash: string } };

    const removed = await engine.perform(capability, {
      type: "ticket.link.remove",
      requestId: "req-link-remove",
      actor: { machineId: "machine-a", memberId: "mem_alex" },
      from: "tkt_alpha",
      to: "tkt_beta",
      linkType: "relates_to",
      expectedFromHash: linked.from.hash,
      expectedToHash: linked.to.hash,
    });

    expect(removed).toMatchObject({
      status: "ok",
      revision: 2,
      data: {
        from: {
          links: expect.not.arrayContaining([
            { targetId: "tkt_beta", type: "relates_to" },
          ]),
        },
        to: {
          links: expect.not.arrayContaining([
            {
              targetId: "tkt_alpha",
              type: "relates_to",
              isInverse: true,
            },
          ]),
        },
      },
    });
    const alphaSource = await readFile(
      join(projectRoot, "tickets", "tkt_alpha.md"),
      "utf8",
    );
    const betaSource = await readFile(
      join(projectRoot, "tickets", "tkt_beta.md"),
      "utf8",
    );
    expect(alphaSource).not.toContain("type: relates_to");
    expect(betaSource).not.toContain("type: relates_to");
  });

  it("soft-deletes and restores a Ticket without losing its bytes", async () => {
    const { engine, capability, projectRoot, snapshot } =
      await openedFixture();
    const ticket = snapshot.tickets[0]!;
    const sourcePath = join(projectRoot, "tickets", `${ticket.id}.md`);
    const sourceBytes = await readFile(sourcePath);

    const deleted = await engine.perform(capability, {
      type: "ticket.soft-delete",
      requestId: "req-delete",
      actor: { machineId: "machine-a", memberId: "mem_alex" },
      ticketId: ticket.id,
      expectedHash: ticket.hash,
    });

    expect(deleted).toMatchObject({
      status: "ok",
      revision: 1,
      data: { ticketId: "tkt_hello", deleted: true },
      notice: { type: "ticket.deleted", entityId: "tkt_hello" },
    });
    await expect(readFile(sourcePath)).rejects.toMatchObject({ code: "ENOENT" });
    const trashedPath = join(
      projectRoot,
      ".kanban",
      "trash",
      ticket.id,
      `${ticket.id}.md`,
    );
    expect(await readFile(trashedPath)).toEqual(sourceBytes);
    expect(
      JSON.parse(
        await readFile(
          join(projectRoot, ".kanban", "trash", ticket.id, "meta.json"),
          "utf8",
        ),
      ),
    ).toEqual({ deletedAt: "2026-07-25T12:00:00.000Z" });

    const restored = await engine.perform(capability, {
      type: "ticket.restore",
      requestId: "req-restore",
      actor: { machineId: "machine-a", memberId: "mem_alex" },
      ticketId: ticket.id,
    });

    expect(restored).toMatchObject({
      status: "ok",
      revision: 2,
      data: expect.objectContaining({ id: "tkt_hello", hash: ticket.hash }),
      notice: { type: "ticket.restored", entityId: "tkt_hello" },
    });
    expect(await readFile(sourcePath)).toEqual(sourceBytes);
    await expect(readFile(trashedPath)).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("confines attachment writes and refuses size and name collisions", async () => {
    const { engine, capability, projectRoot, snapshot } =
      await openedFixture();
    const original = snapshot.tickets[0]!;

    const traversal = await engine.perform(capability, {
      type: "attachment.add",
      requestId: "req-attachment-traversal",
      actor: { machineId: "machine-a" },
      ticketId: original.id,
      expectedHash: original.hash,
      attachmentId: "att_bad",
      filename: "../secret.txt",
      mimeType: "text/plain",
      content: new TextEncoder().encode("bad"),
    });
    expect(traversal).toMatchObject({
      status: "error",
      revision: 0,
      error: { code: "ATTACHMENT_NAME_INVALID" },
    });

    const oversized = await engine.perform(capability, {
      type: "attachment.add",
      requestId: "req-attachment-oversized",
      actor: { machineId: "machine-a" },
      ticketId: original.id,
      expectedHash: original.hash,
      attachmentId: "att_large",
      filename: "large.bin",
      mimeType: "application/octet-stream",
      content: new Uint8Array(9),
    });
    expect(oversized).toMatchObject({
      status: "error",
      revision: 0,
      error: { code: "ATTACHMENT_SIZE_LIMIT" },
    });

    const added = await engine.perform(capability, {
      type: "attachment.add",
      requestId: "req-attachment-add",
      actor: { machineId: "machine-a", memberId: "mem_alex" },
      ticketId: original.id,
      expectedHash: original.hash,
      attachmentId: "att_notes",
      filename: "notes.txt",
      mimeType: "text/plain",
      content: new TextEncoder().encode("hello"),
    });
    expect(added).toMatchObject({
      status: "ok",
      revision: 1,
      data: {
        id: "tkt_hello",
        attachments: [
          {
            id: "att_notes",
            filename: "notes.txt",
            size: 5,
            mimeType: "text/plain",
          },
        ],
      },
      notice: { type: "attachment.added", entityId: "att_notes" },
    });
    expect(
      await readFile(
        join(projectRoot, "attachments", original.id, "notes.txt"),
        "utf8",
      ),
    ).toBe("hello");
    if (added.status !== "ok") {
      return;
    }
    const withAttachment = added.data as { hash: string };

    const collision = await engine.perform(capability, {
      type: "attachment.add",
      requestId: "req-attachment-collision",
      actor: { machineId: "machine-a" },
      ticketId: original.id,
      expectedHash: withAttachment.hash,
      attachmentId: "att_other",
      filename: "NOTES.TXT",
      mimeType: "text/plain",
      content: new TextEncoder().encode("other"),
    });
    expect(collision).toMatchObject({
      status: "error",
      revision: 1,
      error: { code: "ATTACHMENT_NAME_COLLISION" },
    });
    expect(
      await readFile(
        join(projectRoot, "attachments", original.id, "notes.txt"),
        "utf8",
      ),
    ).toBe("hello");

    const removed = await engine.perform(capability, {
      type: "attachment.remove",
      requestId: "req-attachment-remove",
      actor: { machineId: "machine-a", memberId: "mem_alex" },
      ticketId: original.id,
      expectedHash: withAttachment.hash,
      attachmentId: "att_notes",
    });
    expect(removed).toMatchObject({
      status: "ok",
      revision: 2,
      data: { attachments: [] },
      notice: { type: "attachment.removed", entityId: "att_notes" },
    });
    await expect(
      readFile(join(projectRoot, "attachments", original.id, "notes.txt")),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });
});
