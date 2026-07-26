import { z } from "zod";

const identifierSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_.-]+$/);

export const widgetActionSchema = z
  .object({
    version: z.literal(1),
    kind: z.literal("ticket.move"),
    replayId: z
      .string()
      .min(16)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/),
    ticketId: identifierSchema,
    columnId: identifierSchema,
    expectedRevision: z.number().int().nonnegative(),
  })
  .strict();

export type WidgetAction = z.infer<typeof widgetActionSchema>;

const widgetActionsSchema = z
  .array(widgetActionSchema)
  .max(100)
  .superRefine((actions, context) => {
    const replayIds = new Set<string>();
    for (const [index, action] of actions.entries()) {
      if (replayIds.has(action.replayId)) {
        context.addIssue({
          code: "custom",
          message: "duplicate replay id",
          path: [index, "replayId"],
        });
      }
      replayIds.add(action.replayId);
    }
  });

export interface WidgetCapabilityProbe {
  readonly platform: NodeJS.Platform;
  readonly packaged: boolean;
  readonly extensionVerified?: boolean;
  readonly entitlementVerified?: boolean;
}

export type WidgetSupport =
  | Readonly<{ supported: true }>
  | Readonly<{
      supported: false;
      reason:
        | "development_build"
        | "extension_unverified"
        | "missing_entitlement"
        | "unsupported_platform";
    }>;

export function widgetSupport(probe: WidgetCapabilityProbe): WidgetSupport {
  if (probe.platform !== "darwin") {
    return { supported: false, reason: "unsupported_platform" };
  }
  if (!probe.packaged) {
    return { supported: false, reason: "development_build" };
  }
  if (probe.extensionVerified !== true) {
    return { supported: false, reason: "extension_unverified" };
  }
  if (probe.entitlementVerified !== true) {
    return { supported: false, reason: "missing_entitlement" };
  }
  return { supported: true };
}

export function parseWidgetActions(input: unknown): readonly WidgetAction[] {
  let encodedBytes: number;
  try {
    encodedBytes = Buffer.byteLength(JSON.stringify(input), "utf8");
  } catch {
    throw new Error("INVALID_WIDGET_ACTIONS");
  }
  if (encodedBytes > 64 * 1024) {
    throw new Error("INVALID_WIDGET_ACTIONS");
  }
  const parsed = widgetActionsSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error("INVALID_WIDGET_ACTIONS");
  }
  return parsed.data;
}
