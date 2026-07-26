import { z } from "zod";

import type { OpenKanbanApi } from "../shared/api";
import {
  boundedJsonValueSchema,
  exportDestinationRequestSchema,
  fileGrantResultSchema,
  IPC_CHANNELS,
  openExternalRequestSchema,
  opaqueTokenSchema,
  projectCapabilityRequestSchema,
  projectCreateRequestSchema,
  projectNoticeEnvelopeSchema,
  projectOpenResultSchema,
  projectOutcomeSchema,
  projectPerformRequestSchema,
  projectSubscribeRequestSchema,
  sessionAttachOutcomeSchema,
  sessionControlRequestSchema,
  sessionControlOutcomeSchema,
  sessionEventEnvelopeSchema,
  sessionHandleRequestSchema,
  sessionLaunchRequestSchema,
  sessionLaunchOutcomeSchema,
  updateEventSchema,
  updateStatusSchema,
  widgetSupportSchema,
  windowActionRequestSchema,
} from "../shared/contracts";

export interface PreloadIpc {
  invoke(channel: string, payload: unknown): Promise<unknown>;
  on(
    channel: string,
    listener: (event: unknown, payload: unknown) => void,
  ): void;
  removeListener(
    channel: string,
    listener: (event: unknown, payload: unknown) => void,
  ): void;
}

function sameToken(
  left: { readonly token: string },
  right: { readonly token: string },
): boolean {
  return left.token === right.token;
}

export function createPreloadBridge(ipc: PreloadIpc): OpenKanbanApi {
  const project = Object.freeze({
    selectAndOpen: async (): Promise<unknown> => {
      return projectOpenResultSchema.parse(
        await ipc.invoke(IPC_CHANNELS.projectSelectAndOpen, {}),
      );
    },
    create: async (
      input: Parameters<OpenKanbanApi["project"]["create"]>[0],
    ): Promise<unknown> => {
      return projectOpenResultSchema.parse(
        await ipc.invoke(
          IPC_CHANNELS.projectCreate,
          projectCreateRequestSchema.parse(input),
        ),
      );
    },
    quickStart: async (): Promise<unknown> => {
      return projectOpenResultSchema.parse(
        await ipc.invoke(IPC_CHANNELS.projectQuickStart, {}),
      );
    },
    perform: async (
      input: Parameters<OpenKanbanApi["project"]["perform"]>[0],
    ): Promise<unknown> => {
      return projectOutcomeSchema.parse(
        await ipc.invoke(
          IPC_CHANNELS.projectPerform,
          projectPerformRequestSchema.parse(input),
        ),
      );
    },
    close: async (
      input: Parameters<OpenKanbanApi["project"]["close"]>[0],
    ): Promise<void> => {
      await ipc.invoke(
        IPC_CHANNELS.projectClose,
        projectCapabilityRequestSchema.parse(input),
      );
    },
    subscribe: async (
      input: Parameters<OpenKanbanApi["project"]["subscribe"]>[0],
      listener: Parameters<OpenKanbanApi["project"]["subscribe"]>[1],
    ): Promise<() => Promise<void>> => {
      const request = projectSubscribeRequestSchema.parse(input);
      const receive = (_event: unknown, payload: unknown): void => {
        const parsed = projectNoticeEnvelopeSchema.safeParse(payload);
        if (
          parsed.success &&
          sameToken(parsed.data.capability, request.capability)
        ) {
          listener(parsed.data.notice);
        }
      };
      ipc.on(IPC_CHANNELS.projectNotice, receive);
      try {
        await ipc.invoke(IPC_CHANNELS.projectSubscribe, request);
      } catch (error) {
        ipc.removeListener(IPC_CHANNELS.projectNotice, receive);
        throw error;
      }
      return async () => {
        ipc.removeListener(IPC_CHANNELS.projectNotice, receive);
        await ipc.invoke(IPC_CHANNELS.projectUnsubscribe, {
          capability: request.capability,
        });
      };
    },
  } satisfies OpenKanbanApi["project"]);

  const session = Object.freeze({
    launch: async (
      input: Parameters<OpenKanbanApi["session"]["launch"]>[0],
    ): Promise<unknown> => {
      return sessionLaunchOutcomeSchema.parse(
        await ipc.invoke(
          IPC_CHANNELS.sessionLaunch,
          sessionLaunchRequestSchema.parse(input),
        ),
      );
    },
    attach: async (
      input: Parameters<OpenKanbanApi["session"]["attach"]>[0],
      listener: Parameters<OpenKanbanApi["session"]["attach"]>[1],
    ) => {
      const request = sessionHandleRequestSchema.parse(input);
      const receive = (_event: unknown, payload: unknown): void => {
        const parsed = sessionEventEnvelopeSchema.safeParse(payload);
        if (parsed.success && sameToken(parsed.data.handle, request.handle)) {
          listener(parsed.data.event);
        }
      };
      ipc.on(IPC_CHANNELS.sessionEvent, receive);
      let snapshot: unknown;
      try {
        snapshot = sessionAttachOutcomeSchema.parse(
          await ipc.invoke(IPC_CHANNELS.sessionAttach, request),
        );
      } catch (error) {
        ipc.removeListener(IPC_CHANNELS.sessionEvent, receive);
        throw error;
      }
      return Object.freeze({
        snapshot,
        detach: async (): Promise<void> => {
          ipc.removeListener(IPC_CHANNELS.sessionEvent, receive);
          await ipc.invoke(IPC_CHANNELS.sessionDetach, request);
        },
      });
    },
    control: async (
      input: Parameters<OpenKanbanApi["session"]["control"]>[0],
    ): Promise<unknown> => {
      return sessionControlOutcomeSchema.parse(
        await ipc.invoke(
          IPC_CHANNELS.sessionControl,
          sessionControlRequestSchema.parse(input),
        ),
      );
    },
  } satisfies OpenKanbanApi["session"]);

  const system = Object.freeze({
    selectExportDestination: async (
      input: Parameters<
        OpenKanbanApi["system"]["selectExportDestination"]
      >[0],
    ): Promise<unknown> => {
      return fileGrantResultSchema.parse(
        await ipc.invoke(
          IPC_CHANNELS.systemSelectExportDestination,
          exportDestinationRequestSchema.parse(input),
        ),
      );
    },
    reveal: async (
      input: Parameters<OpenKanbanApi["system"]["reveal"]>[0],
    ): Promise<void> => {
      await ipc.invoke(
        IPC_CHANNELS.systemReveal,
        z.object({ grant: opaqueTokenSchema }).strict().parse(input),
      );
    },
    openExternal: async (
      input: Parameters<OpenKanbanApi["system"]["openExternal"]>[0],
    ): Promise<void> => {
      await ipc.invoke(
        IPC_CHANNELS.systemOpenExternal,
        openExternalRequestSchema.parse(input),
      );
    },
    window: async (
      input: Parameters<OpenKanbanApi["system"]["window"]>[0],
    ): Promise<unknown> => {
      return boundedJsonValueSchema
        .or(z.undefined())
        .parse(
          await ipc.invoke(
            IPC_CHANNELS.systemWindow,
            windowActionRequestSchema.parse(input),
          ),
        );
    },
    widgetSupport: async (): Promise<unknown> => {
      return widgetSupportSchema.parse(
        await ipc.invoke(IPC_CHANNELS.systemWidgetSupport, {}),
      );
    },
    updater: Object.freeze({
      status: async (): Promise<unknown> => {
        return updateStatusSchema.parse(
          await ipc.invoke(IPC_CHANNELS.updaterStatus, {}),
        );
      },
      check: async (): Promise<unknown> => {
        return updateStatusSchema.parse(
          await ipc.invoke(IPC_CHANNELS.updaterCheck, {}),
        );
      },
      install: async (): Promise<void> => {
        await ipc.invoke(IPC_CHANNELS.updaterInstall, {});
      },
      restartLater: async (): Promise<void> => {
        await ipc.invoke(IPC_CHANNELS.updaterRestartLater, {});
      },
      dismiss: async (): Promise<void> => {
        await ipc.invoke(IPC_CHANNELS.updaterDismiss, {});
      },
      subscribe: (listener: (event: unknown) => void): (() => void) => {
        const receive = (_event: unknown, payload: unknown): void => {
          const parsed = updateEventSchema.safeParse(payload);
          if (parsed.success) {
            listener(parsed.data);
          }
        };
        ipc.on(IPC_CHANNELS.updaterEvent, receive);
        return () => ipc.removeListener(IPC_CHANNELS.updaterEvent, receive);
      },
    }),
  } satisfies OpenKanbanApi["system"]);

  return Object.freeze({
    version: 1,
    project,
    session,
    system,
  });
}
