import { describe, expect, it, vi } from "vitest";

const spawn = vi.fn();

vi.mock("node-pty", () => ({ spawn }));

describe("nodePtyFactory", () => {
  it("spawns with an argv array and never a shell-interpreted command line", async () => {
    const { nodePtyFactory } = await import("@desktop/main/node-pty-adapter");
    const onData = vi.fn().mockReturnValue({ dispose: vi.fn() });
    const onExit = vi.fn().mockReturnValue({ dispose: vi.fn() });
    spawn.mockReturnValue({
      pid: 4_242,
      onData,
      onExit,
      write: vi.fn(),
      resize: vi.fn(),
      kill: vi.fn(),
    });

    const pty = nodePtyFactory.spawn("/usr/bin/claude", ["--flag", "value"], {
      cwd: "/tmp/project",
      env: { PATH: "/usr/bin" },
      name: "xterm-256color",
      cols: 80,
      rows: 24,
    });

    expect(spawn).toHaveBeenCalledWith(
      "/usr/bin/claude",
      ["--flag", "value"],
      expect.objectContaining({
        name: "xterm-256color",
        cols: 80,
        rows: 24,
        cwd: "/tmp/project",
        env: { PATH: "/usr/bin" },
      }),
    );
    // The second spawn() argument is always an array, never a pre-joined string.
    expect(Array.isArray(spawn.mock.calls[0]?.[1])).toBe(true);
    expect(pty.pid).toBe(4_242);
  });

  it("forwards data/exit listeners and control calls to the underlying pty", async () => {
    const { nodePtyFactory } = await import("@desktop/main/node-pty-adapter");
    const write = vi.fn();
    const resize = vi.fn();
    const kill = vi.fn();
    const onData = vi.fn().mockReturnValue({ dispose: vi.fn() });
    const onExit = vi.fn().mockReturnValue({ dispose: vi.fn() });
    spawn.mockReturnValue({ pid: 1, onData, onExit, write, resize, kill });

    const pty = nodePtyFactory.spawn("claude", [], {
      cwd: "/tmp",
      env: {},
      name: "xterm-256color",
      cols: 80,
      rows: 24,
    });

    const dataListener = vi.fn();
    pty.onData(dataListener);
    expect(onData).toHaveBeenCalledWith(dataListener);

    const exitListener = vi.fn();
    pty.onExit(exitListener);
    expect(onExit).toHaveBeenCalledWith(exitListener);

    pty.write("hello");
    expect(write).toHaveBeenCalledWith("hello");

    pty.resize(100, 40);
    expect(resize).toHaveBeenCalledWith(100, 40);

    pty.kill("SIGTERM");
    expect(kill).toHaveBeenCalledWith("SIGTERM");
  });

  it("rejects executables or arguments containing embedded NUL bytes", async () => {
    const { nodePtyFactory } = await import("@desktop/main/node-pty-adapter");
    spawn.mockClear();

    expect(() =>
      nodePtyFactory.spawn("claude\0", [], {
        cwd: "/tmp",
        env: {},
        name: "xterm-256color",
        cols: 80,
        rows: 24,
      }),
    ).toThrow("INVALID_PTY_ARGUMENT");
    expect(spawn).not.toHaveBeenCalled();

    expect(() =>
      nodePtyFactory.spawn("claude", ["--flag\0"], {
        cwd: "/tmp",
        env: {},
        name: "xterm-256color",
        cols: 80,
        rows: 24,
      }),
    ).toThrow("INVALID_PTY_ARGUMENT");
    expect(spawn).not.toHaveBeenCalled();
  });
});
