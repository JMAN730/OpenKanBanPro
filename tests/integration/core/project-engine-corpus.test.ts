import { cp, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { createProjectEngine } from "@core/index";

const corpusRoot = resolve(
  "outputs/compatibility-corpus/fixtures/projects",
);
const temporaryRoots: string[] = [];

async function copyFixture(name: string): Promise<{
  projectRoot: string;
  recoveryRoot: string;
}> {
  const root = await mkdtemp(join(tmpdir(), "open-kanban-corpus-"));
  temporaryRoots.push(root);
  const projectRoot = join(root, "project");
  await cp(join(corpusRoot, name), projectRoot, { recursive: true });
  return { projectRoot, recoveryRoot: join(root, "private-recovery") };
}

function engine(recoveryStoreRoot: string) {
  return createProjectEngine({
    recoveryStoreRoot,
    now: () => new Date("2026-07-25T12:00:00.000Z"),
    randomId: (() => {
      let sequence = 0;
      return () => `test-${String(++sequence).padStart(4, "0")}`;
    })(),
  });
}

afterEach(async () => {
  await Promise.all(
    temporaryRoots.splice(0).map(async (root) => {
      await rm(root, { force: true, recursive: true });
    }),
  );
});

describe("ProjectEngine compatibility corpus", () => {
  it("loads the complete portable and machine-local surface", async () => {
    const { projectRoot, recoveryRoot } = await copyFixture("full-surface");
    const projectEngine = engine(recoveryRoot);

    const opened = await projectEngine.open({ root: projectRoot });

    expect(opened.status).toBe("opened");
    if (opened.status !== "opened") {
      return;
    }
    expect(opened.snapshot).toMatchObject({
      board: {
        version: 8,
        sprints: [{ id: "spr_1" }],
        epics: [{ id: "epc_platform" }],
      },
      tickets: [
        { id: "tkt_alpha", customFields: { field_story_points: 5 } },
        { id: "tkt_beta" },
      ],
      comments: [
        {
          ticketId: "tkt_alpha",
          available: true,
          records: [{ id: "cmt_1" }],
        },
      ],
      members: [
        { id: "mem_alex", kind: "human" },
        { id: "mem_bot", kind: "agent", reportsTo: "mem_alex" },
      ],
      sessions: [{ sessionId: "sess_demo", state: "open" }],
      leases: [{ resource: "tickets/tkt_alpha" }],
      conflicts: [{ id: "cfl_1", ticketId: "tkt_alpha" }],
      machines: [{ id: "mch_abc123def456", platform: "win32" }],
      agents: {
        status: "available",
        version: 1,
        memberBindings: [{ memberId: "mem_bot", runtimeId: "claude" }],
      },
    });
    expect(opened.snapshot.activity).toHaveLength(2);
    expect(opened.snapshot.activity[0]).toMatchObject({
      ticketId: "tkt_alpha",
      action: "status.changed",
    });

    await expect(
      projectEngine.perform(opened.capability, { type: "member.list" }),
    ).resolves.toMatchObject({
      status: "ok",
      data: [
        { id: "mem_alex" },
        { id: "mem_bot", reportsTo: "mem_alex" },
      ],
    });
    await expect(
      projectEngine.perform(opened.capability, {
        type: "attachment.list",
        ticketId: "tkt_alpha",
      }),
    ).resolves.toMatchObject({
      status: "ok",
      data: [{ id: "att_1", filename: "notes.txt" }],
    });
    await expect(
      projectEngine.perform(opened.capability, {
        type: "activity.list",
        ticketId: "tkt_alpha",
      }),
    ).resolves.toMatchObject({
      status: "ok",
      data: [
        { action: "status.changed" },
        { action: "comment.added" },
      ],
    });
  });

  it("quarantines malformed agents data without replacing or executing it", async () => {
    const { projectRoot, recoveryRoot } = await copyFixture("malformed-agents");
    const agentsPath = join(projectRoot, ".kanban", "agents.yaml");
    const before = await readFile(agentsPath);

    const opened = await engine(recoveryRoot).open({ root: projectRoot });

    expect(opened.status).toBe("opened");
    if (opened.status !== "opened") {
      return;
    }
    expect(opened.snapshot.agents.status).toBe("disabled");
    expect(opened.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "AGENTS_REGISTRY_QUARANTINED",
        classification: "corrupt",
        relativePath: ".kanban/agents.yaml",
        mutationAllowed: true,
      }),
    );
    expect(await readFile(agentsPath)).toEqual(before);
    const quarantine = await readFile(
      join(projectRoot, ".kanban", "agents.yaml.quarantine.log"),
      "utf8",
    );
    expect(quarantine.trim().split("\n")).toHaveLength(1);
    expect(quarantine).not.toContain("not: valid");
  });

  it("isolates traversal attachment metadata while retaining the Ticket", async () => {
    const { projectRoot, recoveryRoot } =
      await copyFixture("security-traversal");
    const outside = join(projectRoot, "..", "Windows", "win.ini");

    const opened = await engine(recoveryRoot).open({ root: projectRoot });

    expect(opened.status).toBe("opened");
    if (opened.status !== "opened") {
      return;
    }
    expect(opened.snapshot.tickets).toMatchObject([
      { id: "tkt_safe", attachments: [] },
    ]);
    expect(opened.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "ATTACHMENT_PATH_REFUSED",
        classification: "security",
        mutationAllowed: true,
      }),
    );
    await expect(stat(outside)).rejects.toMatchObject({ code: "ENOENT" });
  });
});
