import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { registerPrivilegedIpc, type IpcEvent } from "@desktop/main/ipc-host";
import { IPC_CHANNELS } from "@desktop/shared/contracts";

const roots: string[] = [];

async function projectRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "open-kanban-ipc-"));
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

function trustedEvent(): IpcEvent {
  const frame = {
    routingId: 22,
    url: "app://open-kanban/index.html",
  };
  return {
    sender: {
      id: 9,
      mainFrame: frame,
      send: vi.fn(),
    },
    senderFrame: frame,
  };
}

describe("privileged IPC host", () => {
  it("mints a renderer capability after a trusted dialog and injects server-owned actor identity", async () => {
    const handlers = new Map<
      string,
      (event: IpcEvent, payload: unknown) => Promise<unknown>
    >();
    const open = vi.fn().mockResolvedValue({
      status: "opened",
      capability: { token: "native-engine-token" },
      snapshot: { projectId: "project-id", revision: 0 },
      diagnostics: [],
    });
    const perform = vi.fn().mockResolvedValue({
      status: "ok",
      revision: 1,
      data: null,
    });
    const root = await projectRoot();
    registerPrivilegedIpc({
      ipcMain: {
        handle: (channel, handler) => handlers.set(channel, handler),
      },
      projectEngine: {
        open,
        perform,
        observe: async function* () {
          // No notices in this test.
        },
      },
      dialogs: {
        selectProject: vi.fn().mockResolvedValue(root),
        selectSaveDestination: vi.fn().mockResolvedValue(undefined),
      },
      actor: () => ({ machineId: "machine-from-main" }),
      allowedWebContents: (id) => id === 9,
      sessionEngine: {
        launch: vi.fn(),
        attach: vi.fn(),
        detach: vi.fn(),
        control: vi.fn(),
      },
      external: {
        open: vi.fn(),
        reveal: vi.fn(),
      },
      window: { perform: vi.fn() },
      widgetProbe: () => ({
        platform: "win32",
        packaged: true,
      }),
    });

    const event = trustedEvent();
    const opened = (await handlers.get(
      IPC_CHANNELS.projectSelectAndOpen,
    )?.(event, {})) as {
      capability: { token: string };
    };
    expect(opened.capability.token).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(opened)).not.toContain(root);
    expect(JSON.stringify(opened)).not.toContain("native-engine-token");

    await handlers.get(IPC_CHANNELS.projectPerform)?.(event, {
      capability: opened.capability,
      intent: {
        type: "lease.acquire",
        requestId: "request-123",
        resource: "ticket/tkt_1",
      },
    });
    expect(perform).toHaveBeenCalledWith(
      { token: "native-engine-token" },
      {
        type: "lease.acquire",
        requestId: "request-123",
        resource: "ticket/tkt_1",
        actor: { machineId: "machine-from-main" },
      },
    );
  });

  it("rejects a subframe before any privileged adapter is reached", async () => {
    const handlers = new Map<
      string,
      (event: IpcEvent, payload: unknown) => Promise<unknown>
    >();
    const selectProject = vi.fn();
    registerPrivilegedIpc({
      ipcMain: {
        handle: (channel, handler) => handlers.set(channel, handler),
      },
      projectEngine: {
        open: vi.fn(),
        perform: vi.fn(),
        observe: async function* () {},
      },
      dialogs: {
        selectProject,
        selectSaveDestination: vi.fn(),
      },
      actor: () => ({ machineId: "machine" }),
      allowedWebContents: () => true,
      sessionEngine: {
        launch: vi.fn(),
        attach: vi.fn(),
        detach: vi.fn(),
        control: vi.fn(),
      },
      external: { open: vi.fn(), reveal: vi.fn() },
      window: { perform: vi.fn() },
      widgetProbe: () => ({ platform: "win32", packaged: true }),
    });
    const event = trustedEvent();
    event.senderFrame = {
      routingId: 23,
      url: "app://open-kanban/embedded.html",
    };

    await expect(
      handlers.get(IPC_CHANNELS.projectSelectAndOpen)?.(event, {}),
    ).rejects.toMatchObject({ code: "UNTRUSTED_IPC_SENDER" });
    expect(selectProject).not.toHaveBeenCalled();
  });
});
