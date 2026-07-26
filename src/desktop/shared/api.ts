import type { z } from "zod";

import type {
  exportDestinationRequestSchema,
  launchIntentSchema,
  opaqueTokenSchema,
  openExternalRequestSchema,
  projectCreateRequestSchema,
  projectPerformRequestSchema,
  projectSubscribeRequestSchema,
  sessionControlSchema,
  windowActionRequestSchema,
} from "./contracts";

export type ProjectCapability = z.infer<typeof opaqueTokenSchema>;
export type SessionHandle = z.infer<typeof opaqueTokenSchema>;

export interface OpenKanbanApi {
  readonly version: 1;
  readonly project: Readonly<{
    selectAndOpen(): Promise<unknown>;
    create(input: z.infer<typeof projectCreateRequestSchema>): Promise<unknown>;
    quickStart(): Promise<unknown>;
    perform(
      input: z.infer<typeof projectPerformRequestSchema>,
    ): Promise<unknown>;
    close(input: { capability: ProjectCapability }): Promise<void>;
    subscribe(
      input: z.infer<typeof projectSubscribeRequestSchema>,
      listener: (notice: unknown) => void,
    ): Promise<() => Promise<void>>;
  }>;
  readonly session: Readonly<{
    launch(input: {
      projectCapability: ProjectCapability;
      intent: z.infer<typeof launchIntentSchema>;
    }): Promise<unknown>;
    attach(
      input: { handle: SessionHandle },
      listener: (event: unknown) => void,
    ): Promise<{ readonly snapshot: unknown; readonly detach: () => Promise<void> }>;
    control(input: {
      handle: SessionHandle;
      action: z.infer<typeof sessionControlSchema>;
    }): Promise<unknown>;
  }>;
  readonly system: Readonly<{
    selectExportDestination(
      input: z.infer<typeof exportDestinationRequestSchema>,
    ): Promise<unknown>;
    reveal(input: { grant: ProjectCapability }): Promise<void>;
    openExternal(
      input: z.infer<typeof openExternalRequestSchema>,
    ): Promise<void>;
    window(input: z.infer<typeof windowActionRequestSchema>): Promise<unknown>;
    widgetSupport(): Promise<unknown>;
    updater: Readonly<{
      status(): Promise<unknown>;
      check(): Promise<unknown>;
      install(): Promise<void>;
      restartLater(): Promise<void>;
      dismiss(): Promise<void>;
      subscribe(listener: (event: unknown) => void): () => void;
    }>;
  }>;
}

declare global {
  interface Window {
    readonly openKanban: OpenKanbanApi;
  }
}
