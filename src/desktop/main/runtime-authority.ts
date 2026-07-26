import { randomBytes } from "node:crypto";
import { isAbsolute, win32 } from "node:path";

import type {
  AuthorizedRuntime,
  LaunchIntent,
  RuntimeAuthority,
  SessionProjectAuthority,
} from "./session-engine";
import type { RuntimeDetection } from "./runtime-detection";
import { TRUSTED_RUNTIMES } from "./runtime-catalog";

export interface RuntimeDetectorPort {
  detect(runtimeId: string): Promise<RuntimeDetection>;
}

export interface RuntimeGrant {
  readonly token: string;
}

export interface RuntimeGrantInput {
  readonly projectId: string;
  readonly runtimeId: string;
  readonly configurationHash: string;
  readonly executable: string;
  readonly arguments: readonly string[];
}

interface RuntimeGrantRecord extends RuntimeGrantInput {
  readonly token: string;
}

function validExecutable(executable: string): boolean {
  return (
    executable.length > 0 &&
    executable.length <= 4_096 &&
    !executable.includes("\0") &&
    (isAbsolute(executable) || win32.isAbsolute(executable))
  );
}

function validArguments(arguments_: readonly string[]): boolean {
  return (
    arguments_.length <= 64 &&
    arguments_.every(
      (argument) => argument.length <= 4_096 && !argument.includes("\0"),
    )
  );
}

export class RuntimeGrantRegistry {
  readonly #grants = new Map<string, RuntimeGrantRecord>();

  public mint(input: RuntimeGrantInput): RuntimeGrant {
    if (
      !/^[a-z][a-z0-9_-]{0,63}$/.test(input.runtimeId) ||
      input.projectId.length === 0 ||
      input.configurationHash.length === 0 ||
      !validExecutable(input.executable) ||
      !validArguments(input.arguments)
    ) {
      throw new Error("INVALID_CUSTOM_RUNTIME_GRANT");
    }
    const token = randomBytes(32).toString("hex");
    this.#grants.set(token, {
      ...input,
      arguments: Object.freeze([...input.arguments]),
      token,
    });
    return Object.freeze({ token });
  }

  public resolve(
    projectId: string,
    runtimeId: string,
    token: string,
    configurationHash: string,
  ): AuthorizedRuntime | undefined {
    const grant = this.#grants.get(token);
    if (
      grant === undefined ||
      grant.projectId !== projectId ||
      grant.runtimeId !== runtimeId ||
      grant.configurationHash !== configurationHash
    ) {
      return undefined;
    }
    return {
      executable: grant.executable,
      arguments: grant.arguments,
      runtimeId: grant.runtimeId,
    };
  }

  public revoke(token: string): void {
    this.#grants.delete(token);
  }
}

export interface TrustedRuntimeAuthorityOptions {
  readonly detector: RuntimeDetectorPort;
  readonly grants?: RuntimeGrantRegistry;
  readonly platform?: NodeJS.Platform;
  readonly environment?: Readonly<Record<string, string | undefined>>;
}

export class TrustedRuntimeAuthority implements RuntimeAuthority {
  readonly #detector: RuntimeDetectorPort;
  readonly #grants: RuntimeGrantRegistry;
  readonly #platform: NodeJS.Platform;
  readonly #environment: Readonly<Record<string, string | undefined>>;

  public constructor(options: TrustedRuntimeAuthorityOptions) {
    this.#detector = options.detector;
    this.#grants = options.grants ?? new RuntimeGrantRegistry();
    this.#platform = options.platform ?? process.platform;
    this.#environment = options.environment ?? process.env;
  }

  public async resolve(
    project: SessionProjectAuthority,
    intent: LaunchIntent,
  ): Promise<AuthorizedRuntime> {
    if (intent.runtimeId === "plain-shell") {
      if (intent.operatorConfirmedPlainShell !== true) {
        throw new Error("PLAIN_SHELL_CONFIRMATION_REQUIRED");
      }
      return {
        executable:
          this.#platform === "win32"
            ? (this.#environment["COMSPEC"] ?? "pwsh.exe")
            : (this.#environment["SHELL"] ?? "zsh"),
        arguments: [],
        runtimeId: "plain-shell",
      };
    }

    const trusted = TRUSTED_RUNTIMES.get(intent.runtimeId);
    if (trusted !== undefined) {
      const detection = await this.#detector.detect(trusted.id);
      if (!detection.ok) {
        throw new Error("TRUSTED_RUNTIME_UNAVAILABLE");
      }
      return {
        executable: detection.executable,
        arguments: [],
        runtimeId: trusted.id,
      };
    }

    const runtimeGrant = intent.runtimeGrant;
    if (runtimeGrant === undefined) {
      throw new Error("CUSTOM_RUNTIME_GRANT_REQUIRED");
    }
    const custom = this.#grants.resolve(
      project.projectId,
      intent.runtimeId,
      runtimeGrant.token,
      runtimeGrant.configurationHash,
    );
    if (custom === undefined) {
      throw new Error("CUSTOM_RUNTIME_GRANT_DENIED");
    }
    return custom;
  }
}
