export type TrustedRuntimeId =
  | "agy"
  | "aider"
  | "amp"
  | "claude"
  | "codex"
  | "cursor-agent"
  | "goose"
  | "omc"
  | "opencode";

export interface TrustedRuntime {
  readonly id: TrustedRuntimeId;
  readonly executable: string;
  readonly versionArguments: readonly string[];
}

const entries: readonly TrustedRuntime[] = [
  { id: "claude", executable: "claude", versionArguments: ["--version"] },
  { id: "codex", executable: "codex", versionArguments: ["--version"] },
  {
    id: "cursor-agent",
    executable: "cursor-agent",
    versionArguments: ["--version"],
  },
  { id: "aider", executable: "aider", versionArguments: ["--version"] },
  { id: "amp", executable: "amp", versionArguments: ["--version"] },
  { id: "opencode", executable: "opencode", versionArguments: ["--version"] },
  { id: "agy", executable: "agy", versionArguments: ["--version"] },
  { id: "omc", executable: "omc", versionArguments: ["--version"] },
  { id: "goose", executable: "goose", versionArguments: ["--version"] },
] as const;

export const TRUSTED_RUNTIMES: ReadonlyMap<string, TrustedRuntime> = new Map(
  entries.map((runtime) => [runtime.id, Object.freeze(runtime)]),
);

