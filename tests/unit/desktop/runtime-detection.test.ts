import { describe, expect, it, vi } from "vitest";

import {
  RuntimeDetector,
  type SafeExec,
} from "@desktop/main/runtime-detection";

describe("RuntimeDetector", () => {
  it("probes only trusted catalog runtimes with an argv-only, no-shell executor", async () => {
    const execute = vi
      .fn<SafeExec>()
      .mockResolvedValueOnce({
        exitCode: 0,
        stdout: "C:\\Tools\\codex.exe\r\n",
        stderr: "",
        timedOut: false,
      })
      .mockResolvedValueOnce({
        exitCode: 0,
        stdout: "codex 2.7.1\n",
        stderr: "",
        timedOut: false,
      });
    const detector = new RuntimeDetector({ execute, platform: "win32" });

    await expect(detector.detect("codex")).resolves.toMatchObject({
      ok: true,
      runtimeId: "codex",
      version: "2.7.1",
      executable: "C:\\Tools\\codex.exe",
    });

    expect(execute).toHaveBeenNthCalledWith(
      1,
      "where.exe",
      ["codex"],
      expect.objectContaining({
        shell: false,
        timeoutMs: 3_000,
        maxOutputBytes: 65_536,
      }),
    );
    expect(execute).toHaveBeenNthCalledWith(
      2,
      "C:\\Tools\\codex.exe",
      ["--version"],
      expect.objectContaining({ shell: false }),
    );
  });

  it("never executes a Project-supplied runtime identifier", async () => {
    const execute = vi.fn<SafeExec>();
    const detector = new RuntimeDetector({ execute, platform: "linux" });

    await expect(detector.detect("../../evil")).resolves.toEqual({
      ok: false,
      runtimeId: "../../evil",
      reason: "untrusted_runtime",
    });
    expect(execute).not.toHaveBeenCalled();
  });

  it("classifies a bounded probe timeout without throwing", async () => {
    const execute = vi.fn<SafeExec>().mockResolvedValue({
      exitCode: null,
      stdout: "",
      stderr: "",
      timedOut: true,
    });
    const detector = new RuntimeDetector({ execute, platform: "linux" });

    await expect(detector.detect("claude")).resolves.toEqual({
      ok: false,
      runtimeId: "claude",
      reason: "timeout",
    });
  });
});
