import { spawn } from "node-pty";

import type { PtyFactory, PtyProcess, PtySpawnOptions } from "./session-engine";

function assertNoEmbeddedNul(values: readonly string[]): void {
  if (values.some((value) => value.includes("\0"))) {
    throw new Error("INVALID_PTY_ARGUMENT");
  }
}

function spawnPty(
  executable: string,
  arguments_: readonly string[],
  options: PtySpawnOptions,
): PtyProcess {
  assertNoEmbeddedNul([executable, ...arguments_]);
  const pty = spawn(executable, [...arguments_], {
    name: options.name,
    cols: options.cols,
    rows: options.rows,
    cwd: options.cwd,
    env: options.env,
  });

  return Object.freeze({
    get pid() {
      return pty.pid;
    },
    onData: (listener: (data: string) => void) => pty.onData(listener),
    onExit: (
      listener: (exit: {
        readonly exitCode: number;
        readonly signal?: number;
      }) => void,
    ) => pty.onExit(listener),
    write: (data: string) => pty.write(data),
    resize: (columns: number, rows: number) => pty.resize(columns, rows),
    kill: (signal?: string) => pty.kill(signal),
  });
}

/**
 * Production `PtyFactory`. Always spawns the given executable with an argv
 * array (never a shell-interpreted command line), so callers control command
 * injection risk entirely through `runtime-authority`'s allowlist and grant
 * validation rather than through any quoting done here.
 */
export const nodePtyFactory: PtyFactory = Object.freeze({ spawn: spawnPty });
