import { randomBytes } from "node:crypto";
import {
  lstat,
  mkdir,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { join, relative } from "node:path";

export interface ProjectInitialization {
  readonly name: string;
  readonly quickStart: boolean;
  readonly now?: () => Date;
}

export type ProjectInitializer = (
  root: string,
  input: ProjectInitialization,
) => Promise<void>;

export interface SecureProjectLifecycleOptions {
  readonly selectParent: () => Promise<string | undefined>;
  readonly userDataRoot: string;
  readonly initializer: ProjectInitializer;
  readonly now?: () => Date;
}

export class ProjectLifecycleError extends Error {
  public constructor(
    public readonly code:
      | "INVALID_PROJECT_NAME"
      | "PROJECT_TARGET_EXISTS"
      | "UNSAFE_PROJECT_DESTINATION",
  ) {
    super(code);
    this.name = "ProjectLifecycleError";
  }
}

const WINDOWS_RESERVED =
  /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

function validateProjectName(name: string): string {
  const normalized = name.normalize("NFC").trim();
  if (
    normalized.length === 0 ||
    normalized.length > 128 ||
    normalized === "." ||
    normalized === ".." ||
    /[<>:"/\\|?*\0]/.test(normalized) ||
    normalized.endsWith(".") ||
    normalized.endsWith(" ") ||
    WINDOWS_RESERVED.test(normalized) ||
    Buffer.byteLength(normalized, "utf8") > 255
  ) {
    throw new ProjectLifecycleError("INVALID_PROJECT_NAME");
  }
  return normalized;
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return false;
    }
    throw error;
  }
}

function assertDirectChild(parent: string, child: string): void {
  const childRelative = relative(parent, child);
  if (
    childRelative.length === 0 ||
    childRelative.startsWith("..") ||
    childRelative.includes("/") ||
    childRelative.includes("\\")
  ) {
    throw new ProjectLifecycleError("UNSAFE_PROJECT_DESTINATION");
  }
}

async function atomicText(path: string, content: string): Promise<void> {
  const temporary = `${path}.${randomBytes(8).toString("hex")}.tmp`;
  await writeFile(temporary, content, { encoding: "utf8", flag: "wx" });
  await rename(temporary, path);
}

export async function initializeProjectDirectory(
  root: string,
  input: ProjectInitialization,
): Promise<void> {
  const timestamp = (input.now ?? (() => new Date()))().toISOString();
  await Promise.all([
    mkdir(join(root, ".kanban"), { recursive: false }),
    mkdir(join(root, "tickets"), { recursive: false }),
    mkdir(join(root, "attachments"), { recursive: false }),
  ]);
  const board = {
    version: 8,
    columns: [
      { id: "col_backlog", name: "Backlog", order: 0 },
      { id: "col_todo", name: "To do", order: 1 },
      { id: "col_doing", name: "In progress", order: 2 },
      { id: "col_done", name: "Done", order: 3 },
    ],
    tagColors: {},
    fieldDefinitions: [],
    displaySettings: {},
    sprints: [],
    epics: [],
    ganttConfig: {
      scheduleMode: "field_mapping",
      startFieldYamlKey: "startDate",
      endFieldYamlKey: "dueDate",
    },
    metadata: {
      name: input.name,
      isQuickStart: input.quickStart,
      created: timestamp,
    },
  };
  const writes: Promise<void>[] = [
    atomicText(
      join(root, ".kanban", "board.json"),
      `${JSON.stringify(board, null, 2)}\n`,
    ),
    atomicText(
      join(root, ".kanban", ".gitignore"),
      [
        ".cache/",
        "sessions/",
        "machines/",
        "leases/",
        "heartbeats/",
        "conflicts/.scratch/",
        "*.tmp",
        "",
      ].join("\n"),
    ),
    atomicText(
      join(root, "README.md"),
      [
        "<!-- generated-by: open-kanban -->",
        `# ${input.name}`,
        "",
        "This Project stores its Board and Tickets as portable, human-readable files.",
        "",
      ].join("\n"),
    ),
  ];
  if (input.quickStart) {
    writes.push(
      atomicText(
        join(root, "tickets", "tkt_welcome.md"),
        [
          "---",
          "id: tkt_welcome",
          "title: Welcome to Open Kanban",
          "status: col_todo",
          "rank: a0",
          "assignee: ''",
          "tags: []",
          `created: ${timestamp}`,
          "type: task",
          "---",
          "",
          "Use this synthetic Ticket to explore your local-first Project.",
          "",
        ].join("\n"),
      ),
    );
  }
  await Promise.all(writes);
}

export class SecureProjectLifecycle {
  readonly #options: SecureProjectLifecycleOptions;

  public constructor(options: SecureProjectLifecycleOptions) {
    this.#options = options;
  }

  public async create(name: string): Promise<string | undefined> {
    const safeName = validateProjectName(name);
    const selectedParent = await this.#options.selectParent();
    if (selectedParent === undefined) {
      return undefined;
    }
    const parent = await realpath(selectedParent);
    const parentMetadata = await lstat(parent);
    if (!parentMetadata.isDirectory() || parentMetadata.isSymbolicLink()) {
      throw new ProjectLifecycleError("UNSAFE_PROJECT_DESTINATION");
    }
    return this.#createBelow(parent, safeName, false);
  }

  public async quickStart(): Promise<string> {
    await mkdir(this.#options.userDataRoot, { recursive: true });
    const userDataRoot = await realpath(this.#options.userDataRoot);
    const quickStarts = join(userDataRoot, "quick-start");
    if (await exists(quickStarts)) {
      const metadata = await lstat(quickStarts);
      if (!metadata.isDirectory() || metadata.isSymbolicLink()) {
        throw new ProjectLifecycleError("UNSAFE_PROJECT_DESTINATION");
      }
    } else {
      await mkdir(quickStarts);
    }
    const parent = await realpath(quickStarts);
    return this.#createBelow(
      parent,
      `Open Kanban Demo ${Date.now().toString(36)}`,
      true,
    );
  }

  async #createBelow(
    parent: string,
    name: string,
    quickStart: boolean,
  ): Promise<string> {
    const target = join(parent, name);
    assertDirectChild(parent, target);
    if (await exists(target)) {
      throw new ProjectLifecycleError("PROJECT_TARGET_EXISTS");
    }

    const stagingName = `.open-kanban-${randomBytes(12).toString("hex")}.tmp`;
    const staging = join(parent, stagingName);
    assertDirectChild(parent, staging);
    await mkdir(staging, { recursive: false });
    try {
      await this.#options.initializer(staging, {
        name,
        quickStart,
        ...(this.#options.now === undefined ? {} : { now: this.#options.now }),
      });
      if (await exists(target)) {
        throw new ProjectLifecycleError("PROJECT_TARGET_EXISTS");
      }
      await rename(staging, target);
      const canonicalTarget = await realpath(target);
      assertDirectChild(parent, canonicalTarget);
      return canonicalTarget;
    } catch (error) {
      if (await exists(staging)) {
        const metadata = await lstat(staging);
        if (metadata.isDirectory() && !metadata.isSymbolicLink()) {
          await rm(staging, { recursive: true, force: true });
        }
      }
      throw error;
    }
  }
}
