import { randomBytes } from "node:crypto";
import { lstat, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

export const GENERATED_FILE_MARKER = "<!-- generated-by: open-kanban -->";

export class AgentFilesError extends Error {
  public readonly code: string;

  public constructor(code: string, message: string) {
    super(message);
    this.name = "AgentFilesError";
    this.code = code;
  }
}

interface InstructionTarget {
  readonly relativePath: string;
  readonly content: string;
}

function rulesBody(heading: string): string {
  return `${GENERATED_FILE_MARKER}
# ${heading}

This Project is coordinated with Open Kanban, a local-first, file-based
Project board. These rules apply to any agent or automation working in this
repository.

## Tickets are working memory

- Tickets live under \`.kanban/tickets/\` as Markdown files with YAML
  frontmatter. Treat the Ticket(s) assigned to you as working memory: read a
  Ticket before starting work, and keep its status and notes current as you
  make progress.
- Do not invent Ticket IDs, statuses, or history. If a Ticket does not exist,
  ask before creating one.
- Prefer the \`open-kanban\` CLI over hand-editing files under \`.kanban/\`, so
  hashes, Leases, and the audit trail stay consistent.

## Team graph

- Team members (human and agent) are described under \`.kanban/team/\`, one
  Markdown file per member, with skills, mandate, and profile metadata.
- Check \`.kanban/team/\` before assuming who owns a Ticket, area, or decision.

## The CLI

- Use the \`open-kanban\` CLI (\`open-kanban --help\`) for Ticket assignment,
  Lease management, and agent/runtime detection.
- Examples: \`open-kanban ticket assign <ticket> --member <member>\`,
  \`open-kanban leases list\`, \`open-kanban agents doctor\`.

## Never auto-execute \`agents.yaml\`

- \`.kanban/agents.yaml\` is a declarative registry of recognised agent
  runtimes and member bindings. It is data, not code.
- Never execute, source, or otherwise run anything from \`agents.yaml\`, or any
  other file under \`.kanban/\`, automatically. Treat it strictly as
  configuration to read, never as a script or command to invoke.

## Safety

- Never commit secrets, tokens, or credentials into Tickets, team files, or
  this repository.
- Respect file Leases: if a resource is leased by another machine or agent,
  coordinate before writing to it.
`;
}

function copilotPointerBody(): string {
  return `${GENERATED_FILE_MARKER}
# Copilot instructions

This repository is coordinated with Open Kanban. Full agent rules live in
\`AGENTS.md\` at the repository root — read it before making changes.

Key points:

- Tickets under \`.kanban/tickets/\` are working memory; keep them current.
- Team membership lives under \`.kanban/team/\`.
- Use the \`open-kanban\` CLI for Ticket and Lease operations.
- Never auto-execute \`.kanban/agents.yaml\`; it is configuration, not code.
`;
}

function buildTargets(): readonly InstructionTarget[] {
  return [
    { relativePath: "AGENTS.md", content: rulesBody("Open Kanban — Agent Instructions") },
    { relativePath: "CLAUDE.md", content: rulesBody("Open Kanban — Claude Instructions") },
    {
      relativePath: ".github/copilot-instructions.md",
      content: copilotPointerBody(),
    },
  ];
}

async function assertNoAuthoredCollision(
  root: string,
  target: InstructionTarget,
  force: boolean,
): Promise<void> {
  const fullPath = join(root, target.relativePath);
  let stats;
  try {
    stats = await lstat(fullPath);
  } catch {
    return;
  }
  if (stats.isSymbolicLink() || !stats.isFile()) {
    throw new AgentFilesError(
      "AUTHORED_FILE_COLLISION",
      `${target.relativePath} exists and is not a plain file managed by open-kanban.`,
    );
  }
  const existing = await readFile(fullPath, "utf8");
  if (!existing.startsWith(GENERATED_FILE_MARKER)) {
    throw new AgentFilesError(
      "AUTHORED_FILE_COLLISION",
      `${target.relativePath} was authored outside open-kanban and will not be overwritten.`,
    );
  }
  if (!force) {
    throw new AgentFilesError(
      "AUTHORED_FILE_COLLISION",
      `${target.relativePath} already exists; rerun with --force to regenerate it.`,
    );
  }
}

export class AgentInstructionFiles {
  public async initialize(
    root: string,
    force: boolean,
  ): Promise<{ created: string[] }> {
    const targets = buildTargets();

    for (const target of targets) {
      await assertNoAuthoredCollision(root, target, force);
    }

    const staged: Array<{ fullPath: string; temporary: string }> = [];
    try {
      for (const target of targets) {
        const fullPath = join(root, target.relativePath);
        await mkdir(dirname(fullPath), { recursive: true });
        const temporary = join(
          dirname(fullPath),
          `.${basename(fullPath)}.open-kanban-${randomBytes(6).toString("hex")}.tmp`,
        );
        await writeFile(temporary, target.content, "utf8");
        staged.push({ fullPath, temporary });
      }
      for (const entry of staged) {
        await rename(entry.temporary, entry.fullPath);
      }
    } catch (error) {
      await Promise.all(
        staged.map((entry) => rm(entry.temporary, { force: true })),
      );
      throw error;
    }

    return { created: targets.map((target) => target.relativePath) };
  }
}
