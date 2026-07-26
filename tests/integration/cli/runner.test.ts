import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  runCli,
  type CliDependencies,
  type CliIo,
} from "../../../src/cli/runner";

const roots: string[] = [];

async function projectRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "open-kanban-cli-"));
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

function captureIo(isTTY = false): {
  io: CliIo;
  stdout: string[];
  stderr: string[];
} {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    stdout,
    stderr,
    io: {
      stdout: { write: (value) => stdout.push(value) },
      stderr: { write: (value) => stderr.push(value) },
      isTTY,
      confirm: vi.fn().mockResolvedValue(false),
    },
  };
}

function dependencies(root: string): CliDependencies {
  return {
    version: "0.1.0",
    actor: { machineId: "machine-main" },
    projectEngine: {
      open: vi.fn().mockResolvedValue({
        status: "opened",
        capability: { token: "native" },
        snapshot: {
          projectId: "project-id",
          revision: 3,
          tickets: [
            { id: "tkt_1", title: "Roadmap", hash: "sha256:ticket" },
          ],
          members: [{ id: "mem_1", name: "Alex" }],
        },
        diagnostics: [],
      }),
      perform: vi.fn().mockResolvedValue({
        status: "ok",
        revision: 4,
        data: [],
      }),
    },
    runtimeDetector: { detectAll: vi.fn().mockResolvedValue([]) },
    agentFiles: { initialize: vi.fn().mockResolvedValue({ created: [] }) },
    sync: {
      detect: vi.fn().mockResolvedValue({ provider: "local" }),
      status: vi.fn().mockResolvedValue({ state: "ready" }),
      apply: vi.fn().mockResolvedValue({ applied: true, auditReceipt: true }),
    },
    cwd: () => root,
  };
}

describe("CLI process seam", () => {
  it("writes exactly one versioned JSON envelope for a successful command", async () => {
    const root = await projectRoot();
    const deps = dependencies(root);
    const output = captureIo();

    await expect(
      runCli(["--project", root, "--json", "agents", "list"], deps, output.io),
    ).resolves.toBe(0);
    expect(output.stdout).toHaveLength(1);
    expect(output.stderr).toEqual([]);
    expect(JSON.parse(output.stdout[0] ?? "")).toMatchObject({
      version: 1,
      ok: true,
      command: "agents.list",
      data: [],
    });
  });

  it("resolves exact Ticket and Member selectors and routes assignment through ProjectEngine", async () => {
    const root = await projectRoot();
    const deps = dependencies(root);
    const output = captureIo();

    await expect(
      runCli(
        [
          "--project",
          root,
          "--json",
          "ticket",
          "assign",
          "tkt_1",
          "--member",
          "mem_1",
        ],
        deps,
        output.io,
      ),
    ).resolves.toBe(0);
    expect(deps.projectEngine.perform).toHaveBeenCalledWith(
      { token: "native" },
      expect.objectContaining({
        type: "ticket.update",
        ticketId: "tkt_1",
        expectedHash: "sha256:ticket",
        patch: { assignee: "mem_1" },
        actor: { machineId: "machine-main" },
      }),
    );
  });

  it("requires --yes for noninteractive Lease release and performs no mutation", async () => {
    const root = await projectRoot();
    const deps = dependencies(root);
    const output = captureIo(false);

    await expect(
      runCli(
        ["--project", root, "--json", "leases", "release", "ticket/tkt_1"],
        deps,
        output.io,
      ),
    ).resolves.toBe(2);
    expect(deps.projectEngine.perform).not.toHaveBeenCalled();
    const envelope = JSON.parse(output.stdout[0] ?? "") as {
      error: { code: string };
    };
    expect(envelope.error.code).toBe("CONFIRMATION_REQUIRED");
  });
});
