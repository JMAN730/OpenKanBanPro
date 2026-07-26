import { randomUUID } from "node:crypto";
import { realpath, stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";

import type { ProjectActor } from "@core/model/types";

import {
  CliUsageError,
  parseCliArguments,
  type CliCommand,
  type ParsedCli,
} from "./parser";

export const CLI_EXIT = Object.freeze({
  success: 0,
  operational: 1,
  usage: 2,
  notFound: 3,
  validation: 4,
  conflict: 5,
  denied: 6,
  cancelled: 130,
} as const);

export interface CliProjectEngine {
  open(input: { readonly root: string }): Promise<{
    readonly status: "opened" | "recovery" | "refused";
    readonly capability?: unknown;
    readonly snapshot?: unknown;
    readonly diagnostics: readonly unknown[];
  }>;
  perform(capability: unknown, intent: unknown): Promise<unknown>;
}

export interface CliDependencies {
  readonly version: string;
  readonly actor: ProjectActor;
  readonly projectEngine: CliProjectEngine;
  readonly runtimeDetector: Readonly<{
    detectAll(): Promise<readonly unknown[]>;
  }>;
  readonly agentFiles: Readonly<{
    initialize(
      projectRoot: string,
      force: boolean,
    ): Promise<Readonly<Record<string, unknown>>>;
  }>;
  readonly sync: Readonly<{
    detect(projectRoot: string): Promise<unknown>;
    status(projectRoot: string): Promise<unknown>;
    apply(projectRoot: string, actor: ProjectActor): Promise<unknown>;
  }>;
  readonly cwd?: () => string;
}

export interface CliOutput {
  write(value: string): void;
}

export interface CliIo {
  readonly stdout: CliOutput;
  readonly stderr: CliOutput;
  readonly isTTY: boolean;
  confirm(question: string): Promise<boolean>;
}

interface OpenCliProject {
  readonly root: string;
  readonly capability: unknown;
  readonly snapshot: Record<string, unknown>;
  readonly recovery: boolean;
}

class CliFailure extends Error {
  public constructor(
    public readonly exitCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "CliFailure";
  }
}

const HELP = `Open Kanban CLI

Usage:
  open-kanban [--project <dir>] [--json] [--no-color] <command>

Commands:
  agents detect|doctor|list|init-folder [--force]
  leases list|release <resource> [--yes]
  machines list
  sync detect|status|apply
  ticket assign <ticket> (--member <member> | --clear)
`;

function commandName(command: CliCommand): string {
  return `${command.domain}.${command.action}`;
}

function jsonSafe(value: unknown, depth = 0): unknown {
  if (depth > 64 || value === undefined) {
    return null;
  }
  if (
    value === null ||
    typeof value === "boolean" ||
    typeof value === "string"
  ) {
    return value;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 250_000).map((item) => jsonSafe(item, depth + 1));
  }
  if (typeof value !== "object") {
    return null;
  }
  const safe: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value).slice(0, 250_000)) {
    if (
      /(?:body|mandate|environment|envFiltered|password|secret|token|credential|cookie|privateKey|command|arguments)/i.test(
        key,
      )
    ) {
      continue;
    }
    safe[key] = jsonSafe(item, depth + 1);
  }
  return safe;
}

function writeSuccess(
  io: CliIo,
  json: boolean,
  command: string,
  data: unknown,
): void {
  if (json) {
    io.stdout.write(
      `${JSON.stringify({
        version: 1,
        ok: true,
        command,
        data: jsonSafe(data),
      })}\n`,
    );
    return;
  }
  const safe = jsonSafe(data);
  io.stdout.write(
    typeof safe === "string"
      ? `${safe}\n`
      : `${JSON.stringify(safe, null, 2)}\n`,
  );
}

function writeFailure(
  io: CliIo,
  json: boolean,
  failure: CliFailure,
): void {
  if (json) {
    io.stdout.write(
      `${JSON.stringify({
        version: 1,
        ok: false,
        error: {
          code: failure.code,
          message: failure.message,
        },
      })}\n`,
    );
  } else {
    io.stderr.write(`${failure.code}: ${failure.message}\n`);
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asArray(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function outcomeFailure(outcome: Record<string, unknown>): CliFailure {
  if (outcome["status"] === "conflict") {
    return new CliFailure(
      CLI_EXIT.conflict,
      "CONFLICT",
      "The Project changed concurrently; no write was applied.",
    );
  }
  const error = asRecord(outcome["error"]);
  const code =
    typeof error?.["code"] === "string" ? error["code"] : "OPERATION_FAILED";
  if (/(?:LEASE|STALE|CONFLICT)/i.test(code)) {
    return new CliFailure(
      CLI_EXIT.conflict,
      code,
      "The resource is busy or changed concurrently.",
    );
  }
  if (/(?:DENIED|UNAUTHORIZED|PERMISSION)/i.test(code)) {
    return new CliFailure(
      CLI_EXIT.denied,
      code,
      "Permission or authorization was denied.",
    );
  }
  if (/(?:NOT_FOUND|MISSING)/i.test(code)) {
    return new CliFailure(
      CLI_EXIT.notFound,
      code,
      "The requested Project resource was not found.",
    );
  }
  if (/(?:INVALID|VALIDATION|AMBIGUOUS|READ_ONLY)/i.test(code)) {
    return new CliFailure(
      CLI_EXIT.validation,
      code,
      "The operation failed domain validation.",
    );
  }
  return new CliFailure(
    CLI_EXIT.operational,
    code,
    "The operation could not be completed.",
  );
}

async function perform(
  project: OpenCliProject,
  dependencies: CliDependencies,
  intent: Record<string, unknown>,
): Promise<unknown> {
  const raw = await dependencies.projectEngine.perform(
    project.capability,
    intent,
  );
  const outcome = asRecord(raw);
  if (outcome?.["status"] !== "ok") {
    throw outcomeFailure(outcome ?? {});
  }
  return outcome["data"];
}

async function openProject(
  parsed: Extract<ParsedCli, { kind: "command" }>,
  dependencies: CliDependencies,
): Promise<OpenCliProject> {
  const requested = isAbsolute(parsed.project)
    ? parsed.project
    : resolve((dependencies.cwd ?? process.cwd)(), parsed.project);
  let root: string;
  try {
    root = await realpath(requested);
    if (!(await stat(root)).isDirectory()) {
      throw new Error("not a directory");
    }
  } catch {
    throw new CliFailure(
      CLI_EXIT.notFound,
      "PROJECT_NOT_FOUND",
      "The selected directory is not an initialized Project.",
    );
  }
  let opened: Awaited<ReturnType<CliProjectEngine["open"]>>;
  try {
    opened = await dependencies.projectEngine.open({ root });
  } catch {
    throw new CliFailure(
      CLI_EXIT.operational,
      "PROJECT_OPEN_FAILED",
      "The Project could not be opened.",
    );
  }
  const snapshot = asRecord(opened.snapshot);
  if (
    opened.status === "refused" ||
    opened.capability === undefined ||
    snapshot === undefined
  ) {
    throw new CliFailure(
      CLI_EXIT.notFound,
      "PROJECT_NOT_FOUND",
      "The selected directory is not an initialized Project.",
    );
  }
  return {
    root,
    capability: opened.capability,
    snapshot,
    recovery: opened.status === "recovery",
  };
}

function normalizedSelector(value: string): string {
  return value.normalize("NFKC").trim().toLocaleLowerCase("en-US");
}

function resolveSelector(
  records: readonly unknown[],
  selector: string,
  labelField: "name" | "title",
  entity: "Member" | "Ticket",
): Record<string, unknown> {
  const candidates = records
    .map(asRecord)
    .filter((record): record is Record<string, unknown> => record !== undefined);
  const exact = candidates.find((record) => record["id"] === selector);
  if (exact !== undefined) {
    return exact;
  }
  const normalized = normalizedSelector(selector);
  const matches = candidates.filter((record) => {
    const label = record[labelField];
    return (
      typeof label === "string" && normalizedSelector(label) === normalized
    );
  });
  if (matches.length === 0) {
    throw new CliFailure(
      CLI_EXIT.notFound,
      `${entity.toUpperCase()}_NOT_FOUND`,
      `The ${entity} selector did not match.`,
    );
  }
  if (matches.length > 1) {
    throw new CliFailure(
      CLI_EXIT.validation,
      "AMBIGUOUS_SELECTOR",
      `The ${entity} selector is ambiguous.`,
    );
  }
  const match = matches[0];
  if (match === undefined) {
    throw new CliFailure(
      CLI_EXIT.notFound,
      `${entity.toUpperCase()}_NOT_FOUND`,
      `The ${entity} selector did not match.`,
    );
  }
  return match;
}

function assertMutationAllowed(project: OpenCliProject): void {
  if (project.recovery) {
    throw new CliFailure(
      CLI_EXIT.validation,
      "PROJECT_READ_ONLY",
      "Mutation is disabled while the Project is in Recovery Mode.",
    );
  }
}

function assertResource(resource: string): void {
  if (
    resource.length === 0 ||
    resource.length > 512 ||
    resource.startsWith("/") ||
    resource.includes("\\") ||
    resource.includes("\0") ||
    resource.split("/").includes("..") ||
    !/^[A-Za-z0-9_./-]+$/.test(resource)
  ) {
    throw new CliFailure(
      CLI_EXIT.usage,
      "INVALID_RESOURCE",
      "The Lease resource is invalid.",
    );
  }
}

async function executeCommand(
  parsed: Extract<ParsedCli, { kind: "command" }>,
  project: OpenCliProject,
  dependencies: CliDependencies,
  io: CliIo,
): Promise<unknown> {
  const command = parsed.command;
  if (command.domain === "agents") {
    if (command.action === "detect") {
      return dependencies.runtimeDetector.detectAll();
    }
    if (command.action === "list") {
      return perform(project, dependencies, { type: "agents.list" });
    }
    if (command.action === "doctor") {
      const [registry, detections] = await Promise.all([
        perform(project, dependencies, { type: "agents.list" }),
        dependencies.runtimeDetector.detectAll(),
      ]);
      return { registry, detections };
    }
    if (command.action !== "init-folder") {
      throw new CliFailure(
        CLI_EXIT.usage,
        "UNKNOWN_AGENTS_ACTION",
        "The requested agents action is not supported.",
      );
    }
    assertMutationAllowed(project);
    return dependencies.agentFiles.initialize(project.root, command.force);
  }
  if (command.domain === "leases") {
    if (command.action === "list") {
      return perform(project, dependencies, { type: "lease.list" });
    }
    assertMutationAllowed(project);
    assertResource(command.resource);
    if (!command.yes) {
      if (parsed.json || !io.isTTY) {
        throw new CliFailure(
          CLI_EXIT.usage,
          "CONFIRMATION_REQUIRED",
          "Noninteractive Lease release requires --yes.",
        );
      }
      if (
        !(await io.confirm(
          "Release this Lease? The current holder may still be active.",
        ))
      ) {
        throw new CliFailure(
          CLI_EXIT.cancelled,
          "CANCELLED",
          "The operator cancelled the Lease release.",
        );
      }
    }
    await perform(project, dependencies, {
      type: "lease.release",
      requestId: randomUUID(),
      actor: dependencies.actor,
      resource: command.resource,
      force: true,
      reason: "operator CLI release",
    });
    return { resource: command.resource, released: true, auditReceipt: true };
  }
  if (command.domain === "machines") {
    return perform(project, dependencies, { type: "machine.list" });
  }
  if (command.domain === "sync") {
    if (command.action === "detect") {
      return dependencies.sync.detect(project.root);
    }
    if (command.action === "status") {
      return dependencies.sync.status(project.root);
    }
    assertMutationAllowed(project);
    return dependencies.sync.apply(project.root, dependencies.actor);
  }

  assertMutationAllowed(project);
  const ticket = resolveSelector(
    asArray(project.snapshot["tickets"]),
    command.ticketSelector,
    "title",
    "Ticket",
  );
  const ticketId = ticket["id"];
  const expectedHash = ticket["hash"];
  if (typeof ticketId !== "string" || typeof expectedHash !== "string") {
    throw new CliFailure(
      CLI_EXIT.validation,
      "TICKET_INVALID",
      "The selected Ticket is not writable.",
    );
  }
  let assignee = "";
  if (!command.clear) {
    const member = resolveSelector(
      asArray(project.snapshot["members"]),
      command.memberSelector ?? "",
      "name",
      "Member",
    );
    if (typeof member["id"] !== "string") {
      throw new CliFailure(
        CLI_EXIT.validation,
        "MEMBER_INVALID",
        "The selected Member is invalid.",
      );
    }
    assignee = member["id"];
  }
  await perform(project, dependencies, {
    type: "ticket.update",
    requestId: randomUUID(),
    actor: dependencies.actor,
    ticketId,
    expectedHash,
    patch: { assignee },
  });
  return {
    ticketId,
    assignee: command.clear ? null : assignee,
    auditReceipt: true,
  };
}

export async function runCli(
  arguments_: readonly string[],
  dependencies: CliDependencies,
  io: CliIo,
): Promise<number> {
  let parsed: ParsedCli;
  try {
    parsed = parseCliArguments(arguments_);
  } catch (error) {
    const failure =
      error instanceof CliUsageError
        ? new CliFailure(CLI_EXIT.usage, error.code, error.message)
        : new CliFailure(
            CLI_EXIT.operational,
            "OPERATION_FAILED",
            "The command could not be parsed.",
          );
    const json = arguments_.includes("--json");
    writeFailure(io, json, failure);
    return failure.exitCode;
  }

  if (parsed.kind === "version") {
    io.stdout.write(`${dependencies.version}\n`);
    return CLI_EXIT.success;
  }
  if (parsed.kind === "help") {
    io.stdout.write(HELP);
    return CLI_EXIT.success;
  }

  try {
    const project = await openProject(parsed, dependencies);
    const data = await executeCommand(
      parsed,
      project,
      dependencies,
      io,
    );
    writeSuccess(io, parsed.json, commandName(parsed.command), data);
    return CLI_EXIT.success;
  } catch (error) {
    const failure =
      error instanceof CliFailure
        ? error
        : new CliFailure(
            CLI_EXIT.operational,
            "OPERATION_FAILED",
            "The command could not be completed.",
          );
    writeFailure(io, parsed.json, failure);
    return failure.exitCode;
  }
}
