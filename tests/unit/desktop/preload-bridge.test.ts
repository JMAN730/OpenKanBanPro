import { describe, expect, it, vi } from "vitest";

import {
  createPreloadBridge,
  type PreloadIpc,
} from "@desktop/preload/bridge";

describe("preload bridge", () => {
  it("is deeply frozen, exposes no generic IPC/filesystem primitive, and validates inputs before invoke", async () => {
    const invoke = vi.fn<PreloadIpc["invoke"]>().mockResolvedValue({
      status: "ok",
      revision: 1,
    });
    const ipc: PreloadIpc = {
      invoke,
      on: vi.fn(),
      removeListener: vi.fn(),
    };
    const bridge = createPreloadBridge(ipc);

    expect(Object.isFrozen(bridge)).toBe(true);
    expect(Object.isFrozen(bridge.project)).toBe(true);
    expect(Object.keys(bridge)).toEqual([
      "version",
      "project",
      "session",
      "system",
    ]);
    expect(JSON.stringify(Object.keys(bridge))).not.toMatch(
      /ipc|invoke|send|filesystem|\bfs\b/i,
    );

    await expect(
      bridge.project.perform({
        capability: { token: "a".repeat(64) },
        intent: {
          type: "ticket.update",
          requestId: "request-123",
          ticketId: "tkt_1",
          expectedHash: "sha256:old",
          patch: { title: "Safe" },
          path: "C:\\Windows\\win.ini",
        } as never,
      }),
    ).rejects.toThrow();
    expect(invoke).not.toHaveBeenCalled();

    await expect(
      bridge.system.openExternal({ url: "javascript:alert(1)" }),
    ).rejects.toThrow();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("rejects unversioned or over-broad main-process responses", async () => {
    const invoke = vi.fn<PreloadIpc["invoke"]>().mockResolvedValue({
      status: "ok",
      revision: 1,
      data: null,
      internalPath: "C:\\private\\project",
    });
    const bridge = createPreloadBridge({
      invoke,
      on: vi.fn(),
      removeListener: vi.fn(),
    });

    await expect(
      bridge.project.perform({
        capability: { token: "b".repeat(64) },
        intent: { type: "project.snapshot" },
      }),
    ).rejects.toThrow();
  });
});
