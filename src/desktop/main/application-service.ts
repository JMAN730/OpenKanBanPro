import { randomBytes } from "node:crypto";
import { readFile, stat, writeFile } from "node:fs/promises";
import { basename } from "node:path";

import { LIMITS } from "@core/model/limits";
import type {
  Member,
  ProjectActor,
  ProjectCapability,
  ProjectEngine,
  ProjectIntent,
  ProjectNotice,
  ProjectOutcome,
  ProjectSnapshot,
  Ticket,
} from "@core/model/types";

import type { RendererProjectIntent } from "../shared/contracts";
import type {
  ExportKind,
  FileGrantRegistry,
  PublicFileGrant,
} from "./file-grant-registry";
import type { RendererIdentity } from "./project-capability-registry";

/**
 * `ApplicationService` is the deep, capability-scoped module that sits
 * between the privileged IPC boundary (`ipc-host.ts`) and the Core
 * `ProjectEngine`. It:
 *
 *  - Wraps `createProjectEngine` for plain project open/perform/observe.
 *  - Delegates privileged project creation to `project-lifecycle.ts`.
 *  - Implements renderer-only orchestration intents that have no direct
 *    Core `ProjectIntent` equivalent (search, exports, attachment picking)
 *    by composing Core reads/writes with dialog + filesystem access.
 *  - Never lets a raw filesystem path reach the renderer: export writes are
 *    followed by minting an opaque reveal grant instead.
 */

export interface ProjectLifecyclePort {
  create(name: string): Promise<string | undefined>;
  quickStart(): Promise<string>;
}

export interface FileSystemPort {
  readFile(path: string): Promise<Uint8Array>;
  writeFile(path: string, data: Uint8Array): Promise<void>;
  statSize(path: string): Promise<number>;
}

export interface AttachmentSelection {
  readonly path: string;
  readonly filename: string;
  readonly mimeType: string;
}

export interface AttachmentDialogPort {
  selectFile(): Promise<AttachmentSelection | undefined>;
}

export type TicketExportFormat = "md" | "txt" | "json" | "yaml" | "csv" | "pdf";
export type ProjectExportFormat =
  | "flat-csv"
  | "jira-csv"
  | "json"
  | "markdown-zip"
  | "obsidian-zip";
export type TeamExportFormat = "svg" | "png";

export interface SearchHit {
  readonly ticketId: string;
  readonly score: number;
  readonly matchedFields: readonly string[];
  readonly snippet: string;
}

/**
 * Expected shape of the `src/core/search` module (`ProjectSearchIndex`,
 * a stateful FlexSearch wrapper — see `src/core/search/index.ts`). That
 * module is owned by a different workstream; it is loaded with a dynamic
 * import behind a non-literal specifier (see `loadCoreSearchModule`) so
 * this file type-checks and runs whether or not it has landed, and is
 * decoupled from its own in-progress compile state.
 */
export interface CoreSearchIndex {
  indexSnapshot(snapshot: ProjectSnapshot): void;
  query(query: string, limit?: number): readonly SearchHit[];
}

export interface CoreSearchModule {
  new (): CoreSearchIndex;
}

/**
 * Expected shape of the `src/core/exports` module (see
 * `src/core/exports/index.ts`). Every export function is synchronous and
 * positional, returning the encoded document as `string | Uint8Array`
 * rather than a `{filename, mimeType, bytes}` artifact — this service
 * derives the filename from the user-chosen destination path instead, and
 * a small format table below derives the mime type.
 */
export interface CoreExportsModule {
  exportTicket(
    ticket: Ticket,
    format: TicketExportFormat,
  ): string | Uint8Array | Promise<string | Uint8Array>;
  exportProject(
    snapshot: ProjectSnapshot,
    format: CoreProjectExportFormat,
  ): string | Uint8Array | Promise<string | Uint8Array>;
  exportTeam(
    members: readonly Member[],
    format: TeamExportFormat,
  ): string | Uint8Array | Promise<string | Uint8Array>;
}

/** The `src/core/exports` module's own Project export format names. */
type CoreProjectExportFormat =
  | "json-snapshot"
  | "flat-csv"
  | "jira-csv"
  | "markdown-bundle"
  | "obsidian-vault";

// Wire-level `ProjectExportFormat` -> `src/core/exports` format name.
const PROJECT_EXPORT_MODULE_FORMAT: Readonly<
  Record<ProjectExportFormat, CoreProjectExportFormat>
> = {
  "flat-csv": "flat-csv",
  "jira-csv": "jira-csv",
  json: "json-snapshot",
  "markdown-zip": "markdown-bundle",
  "obsidian-zip": "obsidian-vault",
};

const TICKET_EXPORT_KIND: Readonly<Record<TicketExportFormat, ExportKind>> = {
  md: "ticket-markdown",
  txt: "ticket-text",
  json: "ticket-json",
  yaml: "ticket-yaml",
  csv: "ticket-csv",
  pdf: "ticket-pdf",
};

const TICKET_EXPORT_MIME: Readonly<Record<TicketExportFormat, string>> = {
  md: "text/markdown",
  txt: "text/plain",
  json: "application/json",
  yaml: "application/yaml",
  csv: "text/csv",
  pdf: "application/pdf",
};

const PROJECT_EXPORT_KIND: Readonly<Record<ProjectExportFormat, ExportKind>> = {
  "flat-csv": "project-csv",
  "jira-csv": "project-jira",
  json: "project-json",
  "markdown-zip": "project-markdown",
  "obsidian-zip": "project-obsidian",
};

const PROJECT_EXPORT_MIME: Readonly<Record<ProjectExportFormat, string>> = {
  "flat-csv": "text/csv",
  "jira-csv": "text/csv",
  json: "application/json",
  "markdown-zip": "application/zip",
  "obsidian-zip": "application/zip",
};

const TEAM_EXPORT_KIND: Readonly<Record<TeamExportFormat, ExportKind>> = {
  svg: "team-svg",
  png: "team-png",
};

const TEAM_EXPORT_MIME: Readonly<Record<TeamExportFormat, string>> = {
  svg: "image/svg+xml",
  png: "image/png",
};

function toBytes(result: string | Uint8Array): Uint8Array {
  return typeof result === "string" ? new TextEncoder().encode(result) : result;
}

async function loadCoreSearchModule(): Promise<CoreSearchModule> {
  // A non-literal specifier keeps this an untyped `Promise<any>` import as
  // far as tsc is concerned, so the build does not require this
  // (independently owned, possibly not-yet-created) module to exist.
  const specifier: string = "../../core/search";
  const imported = (await import(specifier)) as {
    ProjectSearchIndex?: CoreSearchModule;
    default?: { ProjectSearchIndex?: CoreSearchModule };
  };
  const candidate =
    imported.ProjectSearchIndex ?? imported.default?.ProjectSearchIndex;
  if (typeof candidate !== "function") {
    throw new Error("CORE_SEARCH_MODULE_INVALID");
  }
  return candidate;
}

async function loadCoreExportsModule(): Promise<CoreExportsModule> {
  const specifier: string = "../../core/exports";
  const imported = (await import(specifier)) as Partial<CoreExportsModule> & {
    default?: Partial<CoreExportsModule>;
  };
  const candidate = imported.default ?? imported;
  if (
    typeof candidate.exportTicket !== "function" ||
    typeof candidate.exportProject !== "function" ||
    typeof candidate.exportTeam !== "function"
  ) {
    throw new Error("CORE_EXPORTS_MODULE_INVALID");
  }
  return candidate as CoreExportsModule;
}

const defaultFileSystem: FileSystemPort = {
  readFile: (path) => readFile(path),
  writeFile: (path, data) => writeFile(path, data),
  statSize: async (path) => (await stat(path)).size,
};

export interface ApplicationServiceOptions {
  readonly engine: ProjectEngine;
  readonly fileGrants: FileGrantRegistry;
  readonly attachmentDialog: AttachmentDialogPort;
  readonly lifecycle?: ProjectLifecyclePort;
  readonly fileSystem?: FileSystemPort;
  readonly maxAttachmentBytes?: number;
  readonly loadSearchModule?: () => Promise<CoreSearchModule>;
  readonly loadExportsModule?: () => Promise<CoreExportsModule>;
}

export interface PerformContext {
  readonly actor: ProjectActor;
  readonly renderer: RendererIdentity;
}

export const EXTENDED_INTENT_TYPES = Object.freeze([
  "search.query",
  "ticket.export",
  "project.export",
  "team.export",
  "attachment.selectAndAttach",
] as const);

type ExtendedIntentType = (typeof EXTENDED_INTENT_TYPES)[number];

export type ExtendedRendererIntent = Extract<
  RendererProjectIntent,
  { readonly type: ExtendedIntentType }
>;

export function isExtendedRendererIntent(
  intent: RendererProjectIntent,
): intent is ExtendedRendererIntent {
  return (EXTENDED_INTENT_TYPES as readonly string[]).includes(intent.type);
}

function requestCorrelationId(intent: ExtendedRendererIntent): string {
  return "requestId" in intent ? intent.requestId : randomBytes(16).toString("hex");
}

function errorOutcome(
  revision: number,
  code: string,
  message: string,
  correlationId: string,
  retryable: boolean,
): ProjectOutcome {
  return {
    status: "error",
    revision,
    error: { code, message, retryable, correlationId },
  };
}

export class ApplicationService {
  readonly #engine: ProjectEngine;
  readonly #fileGrants: FileGrantRegistry;
  readonly #attachmentDialog: AttachmentDialogPort;
  readonly #lifecycle: ProjectLifecyclePort | undefined;
  readonly #fileSystem: FileSystemPort;
  readonly #maxAttachmentBytes: number;
  readonly #loadSearchModule: () => Promise<CoreSearchModule>;
  readonly #loadExportsModule: () => Promise<CoreExportsModule>;

  public constructor(options: ApplicationServiceOptions) {
    this.#engine = options.engine;
    this.#fileGrants = options.fileGrants;
    this.#attachmentDialog = options.attachmentDialog;
    this.#lifecycle = options.lifecycle;
    this.#fileSystem = options.fileSystem ?? defaultFileSystem;
    this.#maxAttachmentBytes =
      options.maxAttachmentBytes ?? LIMITS.newAttachmentBytes;
    this.#loadSearchModule = options.loadSearchModule ?? loadCoreSearchModule;
    this.#loadExportsModule =
      options.loadExportsModule ?? loadCoreExportsModule;
  }

  public open(
    input: Parameters<ProjectEngine["open"]>[0],
  ): ReturnType<ProjectEngine["open"]> {
    return this.#engine.open(input);
  }

  public async create(name: string): Promise<string | undefined> {
    if (this.#lifecycle === undefined) {
      throw new Error("PROJECT_CREATION_NOT_CONFIGURED");
    }
    return this.#lifecycle.create(name);
  }

  public async quickStart(): Promise<string> {
    if (this.#lifecycle === undefined) {
      throw new Error("PROJECT_QUICK_START_NOT_CONFIGURED");
    }
    return this.#lifecycle.quickStart();
  }

  public perform(
    capability: ProjectCapability,
    intent: ProjectIntent,
  ): Promise<ProjectOutcome> {
    return this.#engine.perform(capability, intent);
  }

  public observe(
    capability: ProjectCapability,
    after: number,
    signal: AbortSignal,
  ): AsyncIterable<ProjectNotice> {
    return this.#engine.observe(capability, after, signal);
  }

  /**
   * Handles the renderer-only intents in `EXTENDED_INTENT_TYPES` that have
   * no direct Core `ProjectIntent` equivalent (search, exports, attachment
   * picking). Core-aligned intents never reach this method; the IPC host
   * routes those straight to `perform`.
   */
  public async performExtended(
    capability: ProjectCapability,
    intent: ExtendedRendererIntent,
    context: PerformContext,
  ): Promise<ProjectOutcome> {
    switch (intent.type) {
      case "search.query":
        return this.#search(capability, intent);
      case "ticket.export":
        return this.#exportTicket(capability, intent, context);
      case "project.export":
        return this.#exportProject(capability, intent, context);
      case "team.export":
        return this.#exportTeam(capability, intent, context);
      case "attachment.selectAndAttach":
        return this.#selectAndAttach(capability, intent, context);
    }
  }

  async #requireSnapshot(
    capability: ProjectCapability,
  ): Promise<ProjectSnapshot | undefined> {
    const outcome = await this.#engine.perform(capability, {
      type: "project.snapshot",
    });
    if (outcome.status !== "ok") {
      return undefined;
    }
    // The engine's own `project.snapshot` handler always returns the live
    // `ProjectSnapshot` as `data`; this cast documents that trusted,
    // same-process contract rather than re-validating it at runtime.
    return outcome.data as ProjectSnapshot;
  }

  async #search(
    capability: ProjectCapability,
    intent: Extract<ExtendedRendererIntent, { type: "search.query" }>,
  ): Promise<ProjectOutcome> {
    const correlationId = requestCorrelationId(intent);
    const snapshot = await this.#requireSnapshot(capability);
    if (snapshot === undefined) {
      return errorOutcome(
        0,
        "SNAPSHOT_UNAVAILABLE",
        "The Project snapshot could not be read.",
        correlationId,
        true,
      );
    }
    try {
      const SearchIndex = await this.#loadSearchModule();
      const index = new SearchIndex();
      index.indexSnapshot(snapshot);
      const hits = index.query(intent.query, intent.limit);
      return { status: "ok", revision: snapshot.revision, data: { hits } };
    } catch {
      return errorOutcome(
        snapshot.revision,
        "SEARCH_UNAVAILABLE",
        "Search is not available in this build.",
        correlationId,
        true,
      );
    }
  }

  async #writeExportArtifact(
    revision: number,
    kind: ExportKind,
    mimeType: string,
    bytes: Uint8Array,
    destinationGrant: PublicFileGrant,
    context: PerformContext,
    correlationId: string,
  ): Promise<ProjectOutcome> {
    let destinationPath: string;
    try {
      destinationPath = this.#fileGrants.consumeSaveGrant(
        destinationGrant,
        context.renderer,
        kind,
      );
    } catch {
      return errorOutcome(
        revision,
        "EXPORT_DESTINATION_INVALID",
        "The export destination is no longer valid. Choose a destination again.",
        correlationId,
        true,
      );
    }
    await this.#fileSystem.writeFile(destinationPath, bytes);
    const grant = this.#fileGrants.mintRevealGrant(
      context.renderer,
      destinationPath,
    );
    return {
      status: "ok",
      revision,
      data: { grant, filename: basename(destinationPath), mimeType },
    };
  }

  async #exportTicket(
    capability: ProjectCapability,
    intent: Extract<ExtendedRendererIntent, { type: "ticket.export" }>,
    context: PerformContext,
  ): Promise<ProjectOutcome> {
    const correlationId = requestCorrelationId(intent);
    const snapshot = await this.#requireSnapshot(capability);
    if (snapshot === undefined) {
      return errorOutcome(
        0,
        "SNAPSHOT_UNAVAILABLE",
        "The Project snapshot could not be read.",
        correlationId,
        true,
      );
    }
    const ticket = snapshot.tickets.find((item) => item.id === intent.ticketId);
    if (ticket === undefined) {
      return errorOutcome(
        snapshot.revision,
        "TICKET_NOT_FOUND",
        "The Ticket to export does not exist.",
        correlationId,
        false,
      );
    }
    let bytes: Uint8Array;
    try {
      const exportsModule = await this.#loadExportsModule();
      bytes = toBytes(
        await exportsModule.exportTicket(ticket, intent.format),
      );
    } catch {
      return errorOutcome(
        snapshot.revision,
        "EXPORT_UNAVAILABLE",
        "Ticket export is not available in this build.",
        correlationId,
        true,
      );
    }
    return this.#writeExportArtifact(
      snapshot.revision,
      TICKET_EXPORT_KIND[intent.format],
      TICKET_EXPORT_MIME[intent.format],
      bytes,
      intent.destinationGrant,
      context,
      correlationId,
    );
  }

  async #exportProject(
    capability: ProjectCapability,
    intent: Extract<ExtendedRendererIntent, { type: "project.export" }>,
    context: PerformContext,
  ): Promise<ProjectOutcome> {
    const correlationId = requestCorrelationId(intent);
    const snapshot = await this.#requireSnapshot(capability);
    if (snapshot === undefined) {
      return errorOutcome(
        0,
        "SNAPSHOT_UNAVAILABLE",
        "The Project snapshot could not be read.",
        correlationId,
        true,
      );
    }
    let bytes: Uint8Array;
    try {
      const exportsModule = await this.#loadExportsModule();
      bytes = toBytes(
        await exportsModule.exportProject(
          snapshot,
          PROJECT_EXPORT_MODULE_FORMAT[intent.format],
        ),
      );
    } catch {
      return errorOutcome(
        snapshot.revision,
        "EXPORT_UNAVAILABLE",
        "Project export is not available in this build.",
        correlationId,
        true,
      );
    }
    return this.#writeExportArtifact(
      snapshot.revision,
      PROJECT_EXPORT_KIND[intent.format],
      PROJECT_EXPORT_MIME[intent.format],
      bytes,
      intent.destinationGrant,
      context,
      correlationId,
    );
  }

  async #exportTeam(
    capability: ProjectCapability,
    intent: Extract<ExtendedRendererIntent, { type: "team.export" }>,
    context: PerformContext,
  ): Promise<ProjectOutcome> {
    const correlationId = requestCorrelationId(intent);
    const snapshot = await this.#requireSnapshot(capability);
    if (snapshot === undefined) {
      return errorOutcome(
        0,
        "SNAPSHOT_UNAVAILABLE",
        "The Project snapshot could not be read.",
        correlationId,
        true,
      );
    }
    let bytes: Uint8Array;
    try {
      const exportsModule = await this.#loadExportsModule();
      bytes = toBytes(
        await exportsModule.exportTeam(snapshot.members, intent.format),
      );
    } catch {
      return errorOutcome(
        snapshot.revision,
        "EXPORT_UNAVAILABLE",
        "Team export is not available in this build.",
        correlationId,
        true,
      );
    }
    return this.#writeExportArtifact(
      snapshot.revision,
      TEAM_EXPORT_KIND[intent.format],
      TEAM_EXPORT_MIME[intent.format],
      bytes,
      intent.destinationGrant,
      context,
      correlationId,
    );
  }

  async #selectAndAttach(
    capability: ProjectCapability,
    intent: Extract<ExtendedRendererIntent, { type: "attachment.selectAndAttach" }>,
    context: PerformContext,
  ): Promise<ProjectOutcome> {
    const correlationId = requestCorrelationId(intent);
    const selection = await this.#attachmentDialog.selectFile();
    if (selection === undefined) {
      return errorOutcome(
        0,
        "ATTACHMENT_SELECTION_CANCELLED",
        "No file was selected.",
        correlationId,
        true,
      );
    }
    let size: number;
    try {
      size = await this.#fileSystem.statSize(selection.path);
    } catch {
      return errorOutcome(
        0,
        "ATTACHMENT_UNAVAILABLE",
        "The selected file could not be read.",
        correlationId,
        true,
      );
    }
    if (size > this.#maxAttachmentBytes) {
      return errorOutcome(
        0,
        "ATTACHMENT_SIZE_LIMIT",
        "The selected file exceeds the attachment size limit.",
        correlationId,
        false,
      );
    }
    const content = await this.#fileSystem.readFile(selection.path);
    const attachmentId = randomBytes(16).toString("hex");
    return this.#engine.perform(capability, {
      type: "attachment.add",
      requestId: intent.requestId,
      actor: context.actor,
      ticketId: intent.ticketId,
      expectedHash: intent.expectedHash,
      attachmentId,
      filename: selection.filename,
      mimeType: selection.mimeType,
      content,
    });
  }
}
