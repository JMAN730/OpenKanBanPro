import { z } from "zod";

export const IPC_PROTOCOL_VERSION = 1 as const;

export const IPC_CHANNELS = Object.freeze({
  projectSelectAndOpen: "open-kanban:v1:project:select-and-open",
  projectCreate: "open-kanban:v1:project:create",
  projectQuickStart: "open-kanban:v1:project:quick-start",
  projectPerform: "open-kanban:v1:project:perform",
  projectClose: "open-kanban:v1:project:close",
  projectSubscribe: "open-kanban:v1:project:subscribe",
  projectUnsubscribe: "open-kanban:v1:project:unsubscribe",
  projectNotice: "open-kanban:v1:project:notice",
  sessionLaunch: "open-kanban:v1:session:launch",
  sessionAttach: "open-kanban:v1:session:attach",
  sessionDetach: "open-kanban:v1:session:detach",
  sessionControl: "open-kanban:v1:session:control",
  sessionEvent: "open-kanban:v1:session:event",
  systemSelectExportDestination:
    "open-kanban:v1:system:select-export-destination",
  systemReveal: "open-kanban:v1:system:reveal",
  systemOpenExternal: "open-kanban:v1:system:open-external",
  systemWindow: "open-kanban:v1:system:window",
  systemWidgetSupport: "open-kanban:v1:system:widget-support",
  updaterStatus: "open-kanban:v1:updater:status",
  updaterCheck: "open-kanban:v1:updater:check",
  updaterInstall: "open-kanban:v1:updater:install",
  updaterRestartLater: "open-kanban:v1:updater:restart-later",
  updaterDismiss: "open-kanban:v1:updater:dismiss",
  updaterEvent: "open-kanban:v1:updater:event",
} as const);

export const opaqueTokenSchema = z
  .object({ token: z.string().regex(/^[a-f0-9]{64}$/) })
  .strict();

export type OpaqueToken = z.infer<typeof opaqueTokenSchema>;

export type JsonValue =
  | boolean
  | number
  | string
  | null
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

const MAX_IPC_JSON_BYTES = 128 * 1024 * 1024;
const MAX_IPC_JSON_NODES = 1_000_000;
const MAX_IPC_JSON_DEPTH = 64;

function isBoundedJson(input: unknown): input is JsonValue {
  const stack: Array<{ value: unknown; depth: number }> = [
    { value: input, depth: 0 },
  ];
  const seen = new WeakSet<object>();
  let nodes = 0;
  let bytes = 0;
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined || current.depth > MAX_IPC_JSON_DEPTH) {
      return false;
    }
    nodes += 1;
    if (nodes > MAX_IPC_JSON_NODES) {
      return false;
    }
    const value = current.value;
    if (value === null || typeof value === "boolean") {
      bytes += 5;
      continue;
    }
    if (typeof value === "number") {
      if (!Number.isFinite(value)) {
        return false;
      }
      bytes += 24;
      continue;
    }
    if (typeof value === "string") {
      bytes += new TextEncoder().encode(value).byteLength + 2;
      if (bytes > MAX_IPC_JSON_BYTES) {
        return false;
      }
      continue;
    }
    if (typeof value !== "object" || seen.has(value)) {
      return false;
    }
    seen.add(value);
    if (Array.isArray(value)) {
      if (value.length > 250_000) {
        return false;
      }
      for (const item of value) {
        stack.push({ value: item, depth: current.depth + 1 });
      }
      continue;
    }
    const prototype: object | null = Object.getPrototypeOf(value) as object | null;
    if (prototype !== Object.prototype && prototype !== null) {
      return false;
    }
    const entries = Object.entries(value);
    if (entries.length > 250_000) {
      return false;
    }
    for (const [key, item] of entries) {
      bytes += Buffer.byteLength(key, "utf8") + 2;
      stack.push({ value: item, depth: current.depth + 1 });
    }
    if (bytes > MAX_IPC_JSON_BYTES) {
      return false;
    }
  }
  return bytes <= MAX_IPC_JSON_BYTES;
}

export const boundedJsonValueSchema = z.custom<JsonValue>(isBoundedJson, {
  message: "Expected bounded JSON data",
});

const boundedJsonObjectSchema = boundedJsonValueSchema.refine(
  (value) => typeof value === "object" && value !== null && !Array.isArray(value),
);

// Unlike `boundedJsonObjectSchema` (which infers as the wide `JsonValue`
// union because it is built from a `.refine()`), this infers as a precise
// `Record<string, JsonValue>` so it can be assigned directly into core
// `ProjectIntent` fields typed as `Readonly<Record<string, JsonValue>>`
// (e.g. Member metadata) without a cast.
const metadataRecordSchema = z
  .record(z.string().min(1).max(256), boundedJsonValueSchema)
  .refine((value) => Object.keys(value).length <= 1_024, {
    message: "Too many metadata entries",
  });

const idSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_.-]+$/);
const resourceSchema = z
  .string()
  .min(1)
  .max(512)
  .regex(/^[A-Za-z0-9_./-]+$/)
  .refine(
    (resource) =>
      !resource.startsWith("/") &&
      !resource.includes("\\") &&
      !resource.split("/").includes(".."),
  );
const requestIdSchema = z
  .string()
  .min(8)
  .max(128)
  .regex(/^[A-Za-z0-9_.:-]+$/);
const hashSchema = z.string().min(8).max(256);

const ticketPatchSchema = z
  .object({
    assignee: z.string().max(128).optional(),
    body: z.string().max(32 * 1024 * 1024).optional(),
    completedAt: z.string().max(64).optional(),
    dueDate: z.string().max(64).optional(),
    epic: z.string().max(128).optional(),
    icon: z.string().max(256).optional(),
    iconColor: z.string().max(64).optional(),
    modifiedBy: z.string().max(128).optional(),
    priority: z
      .enum(["none", "low", "medium", "high", "critical"])
      .optional(),
    rank: z.string().max(256).optional(),
    sprint: z.string().max(128).optional(),
    startDate: z.string().max(64).optional(),
    status: idSchema.optional(),
    tags: z.array(z.string().max(128)).max(256).optional(),
    title: z.string().min(1).max(8_192).optional(),
    type: z.enum(["task", "bug", "feature", "story", "spike"]).optional(),
  })
  .strict();

const mutationBase = {
  requestId: requestIdSchema,
} as const;

export const rendererProjectIntentSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("project.snapshot") }).strict(),
  z
    .object({
      type: z.literal("activity.list"),
      ticketId: idSchema.optional(),
    })
    .strict(),
  z.object({ type: z.literal("attachment.list"), ticketId: idSchema }).strict(),
  z.object({ type: z.literal("member.list") }).strict(),
  z.object({ type: z.literal("session.list") }).strict(),
  z.object({ type: z.literal("conflict.list") }).strict(),
  z.object({ type: z.literal("lease.list") }).strict(),
  z.object({ type: z.literal("machine.list") }).strict(),
  z.object({ type: z.literal("agents.list") }).strict(),
  z
    .object({
      type: z.literal("ticket.create"),
      ...mutationBase,
      ticket: z
        .object({
          id: idSchema,
          title: z.string().min(1).max(8_192),
          status: idSchema,
          body: z.string().max(32 * 1024 * 1024).optional(),
          rank: z.string().max(256).optional(),
          assignee: z.string().max(128).optional(),
          tags: z.array(z.string().max(128)).max(256).optional(),
          type: z.enum(["task", "bug", "feature", "story", "spike"]).optional(),
          priority: z
            .enum(["none", "low", "medium", "high", "critical"])
            .optional(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      type: z.literal("ticket.update"),
      ...mutationBase,
      ticketId: idSchema,
      expectedHash: hashSchema,
      patch: ticketPatchSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("ticket.move"),
      ...mutationBase,
      ticketId: idSchema,
      expectedHash: hashSchema,
      status: idSchema,
      rank: z.string().max(256),
    })
    .strict(),
  z
    .object({
      type: z.literal("ticket.soft-delete"),
      ...mutationBase,
      ticketId: idSchema,
      expectedHash: hashSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("ticket.restore"),
      ...mutationBase,
      ticketId: idSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("ticket.link.add"),
      ...mutationBase,
      from: idSchema,
      to: idSchema,
      linkType: z.enum(["blocks", "relates_to", "duplicates", "parent"]),
      expectedFromHash: hashSchema,
      expectedToHash: hashSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("ticket.link.remove"),
      ...mutationBase,
      from: idSchema,
      to: idSchema,
      linkType: z.enum(["blocks", "relates_to", "duplicates", "parent"]),
      expectedFromHash: hashSchema,
      expectedToHash: hashSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("attachment.remove"),
      ...mutationBase,
      ticketId: idSchema,
      expectedHash: hashSchema,
      attachmentId: idSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("lease.acquire"),
      ...mutationBase,
      resource: resourceSchema,
      ttlSeconds: z.number().int().min(5).max(300).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("lease.release"),
      ...mutationBase,
      resource: resourceSchema,
      force: z.boolean().optional(),
      reason: z.string().min(1).max(1_024).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("attachment.selectAndAttach"),
      ...mutationBase,
      ticketId: idSchema,
      expectedHash: hashSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("member.create"),
      ...mutationBase,
      member: z
        .object({
          id: idSchema,
          name: z.string().min(1).max(256),
          kind: z.enum(["human", "agent"]),
          status: z.enum(["active", "paused", "retired"]).optional(),
          reportsTo: idSchema.optional(),
          body: z.string().max(1_048_576).optional(),
          metadata: metadataRecordSchema.optional(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      type: z.literal("member.update"),
      ...mutationBase,
      memberId: idSchema,
      expectedHash: hashSchema,
      patch: z
        .object({
          name: z.string().min(1).max(256).optional(),
          kind: z.enum(["human", "agent"]).optional(),
          status: z.enum(["active", "paused", "retired"]).optional(),
          reportsTo: idSchema.nullable().optional(),
          body: z.string().max(1_048_576).optional(),
          metadata: metadataRecordSchema.optional(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      type: z.literal("member.retire"),
      ...mutationBase,
      memberId: idSchema,
      expectedHash: hashSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("session.metadata.open"),
      ...mutationBase,
      session: z
        .object({
          sessionId: idSchema,
          ticketId: idSchema.nullable(),
          kind: z.enum(["ticket-bound", "agent-shell"]),
          memberId: idSchema.nullable(),
          runtimeId: idSchema.nullable(),
          profileId: idSchema.nullable().optional(),
          label: z.string().min(1).max(256),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      type: z.literal("session.metadata.touch"),
      ...mutationBase,
      sessionId: idSchema,
      cols: z.number().int().min(1).max(1_000).optional(),
      rows: z.number().int().min(1).max(1_000).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("session.metadata.close"),
      ...mutationBase,
      sessionId: idSchema,
      exitCode: z.number().int().nullable(),
      exitSignal: z.string().max(64).nullable().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("conflict.resolve"),
      ...mutationBase,
      conflictId: idSchema,
      strategy: z.enum(["current", "rejected", "merged"]),
      expectedTicketHash: hashSchema,
      mergedPatch: ticketPatchSchema.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("search.query"),
      query: z.string().min(1).max(1_024),
      limit: z.number().int().min(1).max(500).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("ticket.export"),
      ...mutationBase,
      ticketId: idSchema,
      format: z.enum(["md", "txt", "json", "yaml", "csv", "pdf"]),
      destinationGrant: opaqueTokenSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("project.export"),
      ...mutationBase,
      format: z.enum([
        "flat-csv",
        "jira-csv",
        "json",
        "markdown-zip",
        "obsidian-zip",
      ]),
      destinationGrant: opaqueTokenSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("team.export"),
      ...mutationBase,
      format: z.enum(["svg", "png"]),
      destinationGrant: opaqueTokenSchema,
    })
    .strict(),
]);

export type RendererProjectIntent = z.infer<
  typeof rendererProjectIntentSchema
>;

export const projectPerformRequestSchema = z
  .object({
    capability: opaqueTokenSchema,
    intent: rendererProjectIntentSchema,
  })
  .strict();

export const projectCapabilityRequestSchema = z
  .object({ capability: opaqueTokenSchema })
  .strict();

export const projectSubscribeRequestSchema = z
  .object({
    capability: opaqueTokenSchema,
    after: z.number().int().nonnegative(),
  })
  .strict();

export const projectCreateRequestSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .refine(
        (name) =>
          !name.includes("/") &&
          !name.includes("\\") &&
          !name.includes("\0"),
      ),
  })
  .strict();

export const runtimeGrantSchema = z
  .object({
    token: z.string().regex(/^[a-f0-9]{64}$/),
    configurationHash: z.string().min(8).max(256),
  })
  .strict();

export const launchIntentSchema = z
  .object({
    runtimeId: z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/),
    memberId: idSchema.optional(),
    ticketId: idSchema.optional(),
    columns: z.number().int().min(1).max(1_000).optional(),
    rows: z.number().int().min(1).max(1_000).optional(),
    operatorConfirmedPlainShell: z.literal(true).optional(),
    runtimeGrant: runtimeGrantSchema.optional(),
  })
  .strict();

export const sessionLaunchRequestSchema = z
  .object({
    projectCapability: opaqueTokenSchema,
    intent: launchIntentSchema,
  })
  .strict();

export const sessionHandleRequestSchema = z
  .object({ handle: opaqueTokenSchema })
  .strict();

export const sessionControlSchema = z.discriminatedUnion("type", [
  z
    .object({ type: z.literal("write"), data: z.string().min(1).max(65_536) })
    .strict(),
  z
    .object({ type: z.literal("inject"), text: z.string().min(1).max(65_536) })
    .strict(),
  z
    .object({
      type: z.literal("resize"),
      columns: z.number().int().min(1).max(1_000),
      rows: z.number().int().min(1).max(1_000),
    })
    .strict(),
  z.object({ type: z.literal("kill") }).strict(),
]);

export const sessionControlRequestSchema = z
  .object({
    handle: opaqueTokenSchema,
    action: sessionControlSchema,
  })
  .strict();

export const exportKindSchema = z.enum([
  "project-csv",
  "project-jira",
  "project-json",
  "project-markdown",
  "project-obsidian",
  "team-png",
  "team-svg",
  "ticket-csv",
  "ticket-json",
  "ticket-markdown",
  "ticket-pdf",
  "ticket-text",
  "ticket-yaml",
]);

export const exportDestinationRequestSchema = z
  .object({
    suggestedName: z
      .string()
      .min(1)
      .max(255)
      .refine(
        (name) =>
          !name.includes("/") &&
          !name.includes("\\") &&
          !name.includes("\0"),
      ),
    kind: exportKindSchema,
  })
  .strict();

export const openExternalRequestSchema = z
  .object({
    url: z
      .url()
      .max(2_048)
      .refine((value) => {
        const protocol = new URL(value).protocol;
        return (
          protocol === "https:" || protocol === "mailto:"
        );
      }),
  })
  .strict();

export const windowActionRequestSchema = z
  .object({
    action: z.enum([
      "close",
      "minimize",
      "toggle-maximize",
      "toggle-full-screen",
      "zoom-in",
      "zoom-out",
      "zoom-reset",
    ]),
  })
  .strict();

export const projectDiagnosticSchema = z
  .object({
    code: z.string().min(1).max(128),
    severity: z.enum(["info", "warning", "error"]),
    classification: z.enum([
      "corrupt",
      "limit",
      "repair",
      "security",
      "unavailable",
      "unsupported",
    ]),
    relativePath: z.string().max(4_096),
    action: z.string().max(2_048),
    mutationAllowed: z.boolean(),
    field: z.string().max(512).optional(),
    sourceHash: z.string().max(256).optional(),
    recoveryCopyId: z.string().max(256).optional(),
    count: z.number().int().nonnegative().optional(),
  })
  .strict();

const diagnosticsSchema = z.array(projectDiagnosticSchema).max(10_000);
const boundedObjectArraySchema = z.array(boundedJsonObjectSchema).max(250_000);

export const projectSnapshotSchema = z
  .object({
    projectId: z.string().min(1).max(256),
    revision: z.number().int().nonnegative(),
    board: boundedJsonObjectSchema,
    tickets: boundedObjectArraySchema,
    comments: boundedObjectArraySchema,
    activity: boundedObjectArraySchema,
    members: boundedObjectArraySchema,
    sessions: boundedObjectArraySchema,
    leases: boundedObjectArraySchema,
    conflicts: boundedObjectArraySchema,
    machines: boundedObjectArraySchema,
    agents: boundedJsonObjectSchema,
    diagnostics: diagnosticsSchema,
    mutationAllowed: z.boolean(),
  })
  .strict()
  .refine(isBoundedJson);

export const recoverySnapshotSchema = z
  .object({
    projectId: z.string().min(1).max(256),
    revision: z.number().int().nonnegative(),
    board: boundedJsonObjectSchema.nullable(),
    tickets: boundedObjectArraySchema,
    diagnostics: diagnosticsSchema,
    mutationAllowed: z.literal(false),
  })
  .strict()
  .refine(isBoundedJson);

export const projectOpenResultSchema = z.discriminatedUnion("status", [
  z
    .object({
      status: z.literal("opened"),
      capability: opaqueTokenSchema,
      snapshot: projectSnapshotSchema,
      diagnostics: diagnosticsSchema,
    })
    .strict(),
  z
    .object({
      status: z.literal("recovery"),
      capability: opaqueTokenSchema,
      snapshot: recoverySnapshotSchema,
      diagnostics: diagnosticsSchema,
    })
    .strict(),
  z
    .object({
      status: z.literal("refused"),
      diagnostics: diagnosticsSchema,
    })
    .strict(),
]);

export const projectNoticeSchema = z
  .object({
    revision: z.number().int().nonnegative(),
    type: z.enum([
      "project.opened",
      "project.repaired",
      "project.external-change",
      "ticket.created",
      "ticket.updated",
      "ticket.deleted",
      "ticket.restored",
      "ticket.links-changed",
      "attachment.added",
      "attachment.removed",
      "lease.changed",
      "conflict.created",
    ]),
    entityId: z.string().max(128).optional(),
    correlationId: z.string().min(1).max(128),
  })
  .strict();

export const projectErrorSchema = z
  .object({
    code: z.string().min(1).max(128),
    message: z.string().max(2_048),
    retryable: z.boolean(),
    correlationId: z.string().min(1).max(128),
    details: boundedJsonObjectSchema.optional(),
  })
  .strict();

export const projectOutcomeSchema = z.discriminatedUnion("status", [
  z
    .object({
      status: z.literal("ok"),
      revision: z.number().int().nonnegative(),
      data: boundedJsonValueSchema.optional(),
      notice: projectNoticeSchema.optional(),
    })
    .strict(),
  z
    .object({
      status: z.literal("conflict"),
      revision: z.number().int().nonnegative(),
      error: projectErrorSchema,
      data: z.object({ conflictId: idSchema }).strict(),
    })
    .strict(),
  z
    .object({
      status: z.literal("error"),
      revision: z.number().int().nonnegative(),
      error: projectErrorSchema,
    })
    .strict(),
]);

export const projectNoticeEnvelopeSchema = z
  .object({
    capability: opaqueTokenSchema,
    notice: projectNoticeSchema,
  })
  .strict();

export const sessionFailureSchema = z
  .object({
    ok: z.literal(false),
    error: z
      .object({
        code: z.enum([
          "INVALID_CONTROL",
          "INVALID_LAUNCH",
          "RUNTIME_NOT_AUTHORIZED",
          "SESSION_LAUNCH_FAILED",
          "UNKNOWN_SESSION",
        ]),
      })
      .strict(),
  })
  .strict();

export const sessionLaunchOutcomeSchema = z.union([
  z
    .object({
      ok: z.literal(true),
      value: z
        .object({
          handle: opaqueTokenSchema,
          sessionId: idSchema,
          pid: z.number().int().nonnegative(),
          state: z.enum(["idle", "running", "exited", "failed"]),
        })
        .strict(),
    })
    .strict(),
  sessionFailureSchema,
]);

export const sessionAttachOutcomeSchema = z.union([
  z
    .object({
      ok: z.literal(true),
      value: z
        .object({
          scrollback: z.string().max(1024 * 1024),
          state: z.enum(["idle", "running", "exited", "failed"]),
        })
        .strict(),
    })
    .strict(),
  sessionFailureSchema,
]);

export const sessionControlOutcomeSchema = z.union([
  z.object({ ok: z.literal(true), value: z.undefined() }).strict(),
  sessionFailureSchema,
]);

export const terminalEventSchema = z.discriminatedUnion("kind", [
  z
    .object({
      protocolVersion: z.literal(1),
      seq: z.number().int().positive(),
      kind: z.literal("data"),
      data: z.string().max(1024 * 1024),
    })
    .strict(),
  z
    .object({
      protocolVersion: z.literal(1),
      seq: z.number().int().positive(),
      kind: z.literal("state"),
      state: z.enum(["idle", "running", "exited", "failed"]),
    })
    .strict(),
  z
    .object({
      protocolVersion: z.literal(1),
      seq: z.number().int().positive(),
      kind: z.literal("exit"),
      exitCode: z.number().int().nullable(),
      signal: z.string().max(64).nullable(),
    })
    .strict(),
]);

export const sessionEventEnvelopeSchema = z
  .object({
    handle: opaqueTokenSchema,
    event: terminalEventSchema,
  })
  .strict();

export const fileGrantResultSchema = z
  .object({
    cancelled: z.boolean(),
    grant: opaqueTokenSchema.optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.cancelled === (value.grant !== undefined)) {
      context.addIssue({
        code: "custom",
        message: "A grant is present exactly when selection succeeds",
      });
    }
  });

export const widgetSupportSchema = z.discriminatedUnion("supported", [
  z.object({ supported: z.literal(true) }).strict(),
  z
    .object({
      supported: z.literal(false),
      reason: z.enum([
        "development_build",
        "extension_unverified",
        "missing_entitlement",
        "unsupported_platform",
      ]),
    })
    .strict(),
]);

export const updateStatusSchema = z.discriminatedUnion("state", [
  z
    .object({
      state: z.literal("disabled"),
      reason: z.enum([
        "development_build",
        "provider_not_configured",
        "provider_not_trusted",
      ]),
    })
    .strict(),
  z.object({ state: z.enum(["idle", "checking", "dismissed"]) }).strict(),
  z
    .object({
      state: z.enum(["available", "ready"]),
      version: z.string().min(1).max(128),
    })
    .strict(),
  z
    .object({
      state: z.literal("failed"),
      error: z
        .object({
          code: z.enum(["UPDATE_CHECK_FAILED", "UPDATE_INSTALL_FAILED"]),
          retryable: z.boolean(),
        })
        .strict(),
    })
    .strict(),
]);

export const updateEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("status"), status: updateStatusSchema }).strict(),
  z
    .object({
      type: z.enum(["update-ready", "restart-later"]),
      version: z.string().min(1).max(128),
    })
    .strict(),
  z.object({ type: z.literal("dismissed") }).strict(),
]);
