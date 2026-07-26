import { execFile } from "node:child_process";

import { TRUSTED_RUNTIMES } from "./runtime-catalog";

export interface SafeExecOptions {
  readonly maxOutputBytes: number;
  readonly shell: false;
  readonly timeoutMs: number;
}

export interface SafeExecResult {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
}

export type SafeExec = (
  executable: string,
  arguments_: readonly string[],
  options: SafeExecOptions,
) => Promise<SafeExecResult>;

export type RuntimeDetection =
  | {
      readonly ok: true;
      readonly runtimeId: string;
      readonly executable: string;
      readonly version: string | null;
    }
  | {
      readonly ok: false;
      readonly runtimeId: string;
      readonly reason:
        | "not_on_path"
        | "timeout"
        | "untrusted_runtime"
        | "version_command_failed";
    };

export interface RuntimeDetectorOptions {
  readonly execute?: SafeExec;
  readonly platform?: NodeJS.Platform;
}

const EXEC_OPTIONS: SafeExecOptions = Object.freeze({
  timeoutMs: 3_000,
  maxOutputBytes: 65_536,
  shell: false,
});

function containsNul(values: readonly string[]): boolean {
  return values.some((value) => value.includes("\0"));
}

export const executeFileSafely: SafeExec = async (
  executable,
  arguments_,
  options,
) => {
  if (containsNul([executable, ...arguments_])) {
    return {
      exitCode: 1,
      stdout: "",
      stderr: "",
      timedOut: false,
    };
  }

  return new Promise((resolveResult) => {
    execFile(
      executable,
      [...arguments_],
      {
        encoding: "utf8",
        env: process.env,
        maxBuffer: options.maxOutputBytes,
        shell: false,
        timeout: options.timeoutMs,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        const processError =
          error as (Error & {
            readonly code?: number | string;
            readonly killed?: boolean;
            readonly signal?: string;
          }) | null;
        resolveResult({
          exitCode:
            processError === null
              ? 0
              : typeof processError.code === "number"
                ? processError.code
                : null,
          stdout: stdout.slice(0, options.maxOutputBytes),
          stderr: stderr.slice(0, options.maxOutputBytes),
          timedOut:
            processError?.killed === true &&
            (processError.signal === "SIGTERM" ||
              processError.code === "ETIMEDOUT"),
        });
      },
    );
  });
};

function parseVersion(output: string): string | null {
  for (const line of output.split(/\r?\n/)) {
    if (/^\s*\d{4}-\d{2}-\d{2}\s*$/.test(line)) {
      continue;
    }
    const match = line.match(
      /(?:^|[^\d])(\d+\.\d+(?:\.\d+)?(?:[.+-][0-9A-Za-z.-]+)?)(?:$|[^\d])/,
    );
    if (match?.[1] !== undefined) {
      return match[1];
    }
  }
  return null;
}

export class RuntimeDetector {
  readonly #execute: SafeExec;
  readonly #platform: NodeJS.Platform;

  public constructor(options: RuntimeDetectorOptions = {}) {
    this.#execute = options.execute ?? executeFileSafely;
    this.#platform = options.platform ?? process.platform;
  }

  public async detect(runtimeId: string): Promise<RuntimeDetection> {
    const runtime = TRUSTED_RUNTIMES.get(runtimeId);
    if (runtime === undefined) {
      return { ok: false, runtimeId, reason: "untrusted_runtime" };
    }

    const locator = this.#platform === "win32" ? "where.exe" : "which";
    const lookup = await this.#execute(
      locator,
      [runtime.executable],
      EXEC_OPTIONS,
    );
    if (lookup.timedOut) {
      return { ok: false, runtimeId, reason: "timeout" };
    }
    const executable = lookup.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0);
    if (lookup.exitCode !== 0 || executable === undefined) {
      return { ok: false, runtimeId, reason: "not_on_path" };
    }

    const versionProbe = await this.#execute(
      executable,
      runtime.versionArguments,
      EXEC_OPTIONS,
    );
    if (versionProbe.timedOut) {
      return { ok: false, runtimeId, reason: "timeout" };
    }
    if (versionProbe.exitCode !== 0) {
      return { ok: false, runtimeId, reason: "version_command_failed" };
    }
    return {
      ok: true,
      runtimeId,
      executable,
      version: parseVersion(versionProbe.stdout),
    };
  }

  public async detectAll(): Promise<readonly RuntimeDetection[]> {
    return Promise.all(
      [...TRUSTED_RUNTIMES.keys()].map(async (runtimeId) =>
        this.detect(runtimeId),
      ),
    );
  }
}
