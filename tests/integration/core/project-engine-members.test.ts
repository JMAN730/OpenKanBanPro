import { cp, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { createProjectEngine } from "@core/index";

const fixture = resolve(
  "outputs/compatibility-corpus/fixtures/projects/full-surface",
);
const roots: string[] = [];

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map(async (root) => {
      await rm(root, { recursive: true, force: true });
    }),
  );
});

describe("ProjectEngine Members", () => {
  it("creates, validates hierarchy, updates, and retires Members with CAS", async () => {
    const root = await mkdtemp(join(tmpdir(), "open-kanban-member-"));
    roots.push(root);
    const projectRoot = join(root, "project");
    await cp(fixture, projectRoot, { recursive: true });
    let sequence = 0;
    const engine = createProjectEngine({
      recoveryStoreRoot: join(root, "recovery"),
      now: () => new Date("2026-07-25T12:00:00.000Z"),
      randomId: () => `member-${String(++sequence).padStart(4, "0")}`,
    });
    const opened = await engine.open({ root: projectRoot });
    if (opened.status !== "opened") {
      throw new Error(`fixture did not open: ${opened.status}`);
    }

    const created = await engine.perform(opened.capability, {
      type: "member.create",
      requestId: "req-member-create",
      actor: { machineId: "machine-a", memberId: "mem_alex" },
      member: {
        id: "mem_new",
        name: "New Agent",
        kind: "agent",
        status: "active",
        reportsTo: "mem_alex",
        body: "Independent Member dossier.",
        metadata: {
          persona: "Careful reviewer",
          mandate: "Review bounded changes.",
          recommendedRuntime: "codex",
        },
      },
    });
    expect(created).toMatchObject({
      status: "ok",
      revision: 1,
      data: {
        id: "mem_new",
        kind: "agent",
        reportsTo: "mem_alex",
        extensions: {
          persona: "Careful reviewer",
          mandate: "Review bounded changes.",
          recommendedRuntime: "codex",
        },
        hash: expect.stringMatching(/^sha256:[a-f0-9]{64}$/u),
      },
      notice: { type: "member.created", entityId: "mem_new" },
    });
    if (created.status !== "ok") {
      return;
    }
    const newMember = created.data as { hash: string };
    expect(
      await readFile(
        join(
          projectRoot,
          ".kanban",
          "team",
          "members",
          "mem_new.md",
        ),
        "utf8",
      ),
    ).toContain("recommendedRuntime: codex");

    const alex = opened.snapshot.members.find(
      (member) => member.id === "mem_alex",
    )!;
    const cycle = await engine.perform(opened.capability, {
      type: "member.update",
      requestId: "req-member-cycle",
      actor: { machineId: "machine-a" },
      memberId: "mem_alex",
      expectedHash: alex.hash,
      patch: { reportsTo: "mem_new" },
    });
    expect(cycle).toMatchObject({
      status: "error",
      revision: 1,
      error: { code: "MEMBER_HIERARCHY_CYCLE" },
    });

    const updated = await engine.perform(opened.capability, {
      type: "member.update",
      requestId: "req-member-update",
      actor: { machineId: "machine-a", memberId: "mem_alex" },
      memberId: "mem_new",
      expectedHash: newMember.hash,
      patch: { name: "New Reviewer", status: "paused", reportsTo: null },
    });
    expect(updated).toMatchObject({
      status: "ok",
      revision: 2,
      data: {
        id: "mem_new",
        name: "New Reviewer",
        status: "paused",
      },
      notice: { type: "member.updated", entityId: "mem_new" },
    });
    if (updated.status !== "ok") {
      return;
    }
    const paused = updated.data as { hash: string };

    const retired = await engine.perform(opened.capability, {
      type: "member.retire",
      requestId: "req-member-retire",
      actor: { machineId: "machine-a", memberId: "mem_alex" },
      memberId: "mem_new",
      expectedHash: paused.hash,
    });
    expect(retired).toMatchObject({
      status: "ok",
      revision: 3,
      data: { id: "mem_new", status: "retired" },
    });

    const stale = await engine.perform(opened.capability, {
      type: "member.update",
      requestId: "req-member-stale",
      actor: { machineId: "machine-b" },
      memberId: "mem_new",
      expectedHash: newMember.hash,
      patch: { name: "Stale Member" },
    });
    expect(stale).toMatchObject({
      status: "error",
      revision: 3,
      error: { code: "MEMBER_STALE_WRITE", retryable: true },
    });
  });

  it("atomically revokes Agent registry bindings when a Member is demoted from agent to human", async () => {
    const root = await mkdtemp(join(tmpdir(), "open-kanban-member-demote-"));
    roots.push(root);
    const projectRoot = join(root, "project");
    await cp(fixture, projectRoot, { recursive: true });
    let sequence = 0;
    const engine = createProjectEngine({
      recoveryStoreRoot: join(root, "recovery"),
      now: () => new Date("2026-07-25T12:00:00.000Z"),
      randomId: () => `member-demote-${String(++sequence).padStart(4, "0")}`,
    });
    const opened = await engine.open({ root: projectRoot });
    if (opened.status !== "opened") {
      throw new Error(`fixture did not open: ${opened.status}`);
    }
    expect(opened.snapshot.agents.memberBindings).toEqual([
      expect.objectContaining({ memberId: "mem_bot", runtimeId: "claude" }),
    ]);
    const bot = opened.snapshot.members.find(
      (member) => member.id === "mem_bot",
    )!;
    expect(bot.kind).toBe("agent");

    const demoted = await engine.perform(opened.capability, {
      type: "member.update",
      requestId: "req-member-demote",
      actor: { machineId: "machine-a", memberId: "mem_alex" },
      memberId: "mem_bot",
      expectedHash: bot.hash,
      patch: { kind: "human" },
    });
    expect(demoted).toMatchObject({
      status: "ok",
      data: { id: "mem_bot", kind: "human" },
      notice: { type: "member.updated", entityId: "mem_bot" },
    });

    const agentsSource = await readFile(
      join(projectRoot, ".kanban", "agents.yaml"),
      "utf8",
    );
    expect(agentsSource).not.toContain("mem_bot");
    expect(agentsSource).toContain("syncRules");

    const queried = await engine.perform(opened.capability, {
      type: "agents.list",
    });
    expect(queried).toMatchObject({
      status: "ok",
      data: { status: "available", memberBindings: [] },
    });

    await expect(
      stat(join(projectRoot, ".kanban", "agents.yaml.quarantine.log")),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("succeeds a Member demotion without touching missing agents.yaml", async () => {
    const root = await mkdtemp(join(tmpdir(), "open-kanban-member-demote-"));
    roots.push(root);
    const projectRoot = join(root, "project");
    await cp(
      resolve("outputs/compatibility-corpus/fixtures/projects/minimal-v8"),
      projectRoot,
      { recursive: true },
    );
    await cp(
      join(fixture, ".kanban", "team", "members", "mem_bot.md"),
      join(projectRoot, ".kanban", "team", "members", "mem_bot.md"),
    );
    let sequence = 0;
    const engine = createProjectEngine({
      recoveryStoreRoot: join(root, "recovery"),
      now: () => new Date("2026-07-25T12:00:00.000Z"),
      randomId: () => `member-demote-noop-${String(++sequence).padStart(4, "0")}`,
    });
    const opened = await engine.open({ root: projectRoot });
    if (opened.status !== "opened") {
      throw new Error(`fixture did not open: ${opened.status}`);
    }
    expect(opened.snapshot.agents.status).toBe("missing");
    const bot = opened.snapshot.members.find(
      (member) => member.id === "mem_bot",
    )!;

    const demoted = await engine.perform(opened.capability, {
      type: "member.update",
      requestId: "req-member-demote-noop",
      actor: { machineId: "machine-a" },
      memberId: "mem_bot",
      expectedHash: bot.hash,
      patch: { kind: "human" },
    });
    expect(demoted).toMatchObject({
      status: "ok",
      data: { id: "mem_bot", kind: "human" },
    });
    await expect(
      stat(join(projectRoot, ".kanban", "agents.yaml")),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });
});
