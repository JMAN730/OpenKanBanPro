import type {
  ProjectActor,
  ProjectIntent,
  ProjectNotice,
  ProjectOutcome,
} from "@core/model/types";

import {
  isExtendedRendererIntent,
  type ExtendedRendererIntent,
} from "./application-service";
import type {
  RendererIdentity,
  ResolvedProjectAuthority,
} from "./project-capability-registry";
import {
  CapabilityError,
  ProjectCapabilityRegistry,
} from "./project-capability-registry";
import { FileGrantError, FileGrantRegistry } from "./file-grant-registry";
import type {
  LaunchIntent,
  SessionEngine,
  TerminalSink,
} from "./session-engine";
import {
  exportDestinationRequestSchema,
  IPC_CHANNELS,
  openExternalRequestSchema,
  opaqueTokenSchema,
  projectCapabilityRequestSchema,
  projectCreateRequestSchema,
  projectPerformRequestSchema,
  projectSubscribeRequestSchema,
  sessionControlRequestSchema,
  sessionHandleRequestSchema,
  sessionLaunchRequestSchema,
  windowActionRequestSchema,
} from "../shared/contracts";
import { widgetSupport, type WidgetCapabilityProbe } from "./widget-boundary";
import type {
  SecureUpdaterBoundary,
  UpdateEvent,
  UpdateStatus,
} from "./updater-boundary";

export interface IpcFrame {
  readonly routingId: number;
  readonly url: string;
}

export interface IpcSender {
  readonly id: number;
  readonly mainFrame: IpcFrame | null;
  send(channel: string, payload: unknown): void;
}

export interface IpcEvent {
  readonly sender: IpcSender;
  senderFrame: IpcFrame | null;
}

export interface IpcMainPort {
  handle(
    channel: string,
    handler: (event: IpcEvent, payload: unknown) => Promise<unknown>,
  ): void;
}

interface OpenedPort {
  readonly status: "opened" | "recovery";
  readonly capability: { readonly token: string };
  readonly snapshot: unknown;
  readonly diagnostics: readonly unknown[];
}

interface RefusedPort {
  readonly status: "refused";
  readonly diagnostics: readonly unknown[];
}

export interface ProjectEnginePort {
  open(input: { readonly root: string }): Promise<OpenedPort | RefusedPort>;
  perform(capability: unknown, intent: ProjectIntent): Promise<ProjectOutcome>;
  observe(
    capability: unknown,
    after: number,
    signal: AbortSignal,
  ): AsyncIterable<ProjectNotice>;
  /**
   * Handles renderer-only intents with no direct Core `ProjectIntent`
   * equivalent (search, exports, attachment picking). Optional so existing
   * lightweight `ProjectEnginePort` test doubles that only implement the
   * Core-aligned surface keep working unchanged.
   */
  performExtended?(
    capability: unknown,
    intent: ExtendedRendererIntent,
    context: Readonly<{ actor: ProjectActor; renderer: RendererIdentity }>,
  ): Promise<ProjectOutcome>;
}

export interface DialogPort {
  selectProject(): Promise<string | undefined>;
  selectSaveDestination(input: {
    readonly suggestedName: string;
    readonly kind: string;
  }): Promise<string | undefined>;
}

export interface ProjectLifecyclePort {
  create(name: string): Promise<string | undefined>;
  quickStart(): Promise<string>;
}

export interface SessionEnginePort {
  launch: SessionEngine["launch"];
  attach: SessionEngine["attach"];
  detach: SessionEngine["detach"];
  control: SessionEngine["control"];
}

export interface PrivilegedIpcOptions {
  readonly ipcMain: IpcMainPort;
  readonly projectEngine: ProjectEnginePort;
  readonly dialogs: DialogPort;
  readonly lifecycle?: ProjectLifecyclePort;
  readonly actor: (renderer: RendererIdentity) => ProjectActor;
  readonly allowedWebContents: (id: number) => boolean;
  readonly allowedDevelopmentOrigin?: string;
  readonly sessionEngine: SessionEnginePort;
  readonly external: Readonly<{
    open(url: string): Promise<void>;
    reveal(path: string): Promise<void>;
  }>;
  readonly window: Readonly<{
    perform(action: string): Promise<unknown>;
  }>;
  readonly widgetProbe: () => WidgetCapabilityProbe;
  readonly capabilities?: ProjectCapabilityRegistry;
  readonly fileGrants?: FileGrantRegistry;
  readonly updater?: Pick<
    SecureUpdaterBoundary,
    | "check"
    | "dismiss"
    | "install"
    | "restartLater"
    | "status"
    | "subscribe"
  >;
}

export class PrivilegedBoundaryError extends Error {
  public constructor(
    public readonly code:
      | "CAPABILITY_DENIED"
      | "CAPABILITY_INVALID"
      | "CAPABILITY_STALE"
      | "FILE_GRANT_DENIED"
      | "INVALID_DIALOG_PATH"
      | "INVALID_REQUEST"
      | "PROJECT_SELECTION_CANCELLED"
      | "REQUEST_REJECTED"
      | "SESSION_DENIED"
      | "UNTRUSTED_IPC_SENDER",
  ) {
    super(code);
    this.name = "PrivilegedBoundaryError";
  }
}

function rendererOrigin(
  urlText: string,
  developmentOrigin: string | undefined,
): string | undefined {
  try {
    const url = new URL(urlText);
    if (
      url.protocol === "app:" &&
      url.hostname === "open-kanban" &&
      url.username === "" &&
      url.password === "" &&
      url.port === ""
    ) {
      return "app://open-kanban";
    }
    if (
      developmentOrigin !== undefined &&
      url.origin === developmentOrigin &&
      (url.protocol === "http:" || url.protocol === "https:")
    ) {
      return developmentOrigin;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function trustedRenderer(
  event: IpcEvent,
  options: PrivilegedIpcOptions,
): RendererIdentity {
  const frame = event.senderFrame;
  if (
    frame === null ||
    event.sender.mainFrame !== frame ||
    !options.allowedWebContents(event.sender.id)
  ) {
    throw new PrivilegedBoundaryError("UNTRUSTED_IPC_SENDER");
  }
  const origin = rendererOrigin(frame.url, options.allowedDevelopmentOrigin);
  if (origin === undefined) {
    throw new PrivilegedBoundaryError("UNTRUSTED_IPC_SENDER");
  }
  return {
    webContentsId: event.sender.id,
    frameRoutingId: frame.routingId,
    origin,
  };
}

function sameRenderer(
  expected: RendererIdentity,
  actual: RendererIdentity,
): boolean {
  return (
    expected.webContentsId === actual.webContentsId &&
    expected.frameRoutingId === actual.frameRoutingId &&
    expected.origin === actual.origin
  );
}

function projectId(snapshot: unknown): string | undefined {
  if (
    typeof snapshot === "object" &&
    snapshot !== null &&
    "projectId" in snapshot &&
    typeof snapshot.projectId === "string" &&
    snapshot.projectId.length > 0
  ) {
    return snapshot.projectId;
  }
  return undefined;
}

function safeError(error: unknown): PrivilegedBoundaryError {
  if (error instanceof PrivilegedBoundaryError) {
    return error;
  }
  if (error instanceof CapabilityError || error instanceof FileGrantError) {
    return new PrivilegedBoundaryError(error.code);
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    error.name === "ZodError"
  ) {
    return new PrivilegedBoundaryError("INVALID_REQUEST");
  }
  return new PrivilegedBoundaryError("REQUEST_REJECTED");
}

function handler(
  operation: (event: IpcEvent, payload: unknown) => Promise<unknown>,
): (event: IpcEvent, payload: unknown) => Promise<unknown> {
  return async (event, payload) => {
    try {
      return await operation(event, payload);
    } catch (error) {
      throw safeError(error);
    }
  };
}

export function registerPrivilegedIpc(options: PrivilegedIpcOptions): void {
  const capabilities =
    options.capabilities ?? new ProjectCapabilityRegistry();
  const fileGrants = options.fileGrants ?? new FileGrantRegistry();
  const subscriptions = new Map<string, AbortController>();
  const sessionOwners = new Map<string, RendererIdentity>();
  const sessionSinks = new Map<string, TerminalSink>();
  const updaterSubscribers = new Map<number, IpcSender>();
  options.updater?.subscribe((updateEvent: UpdateEvent) => {
    for (const [id, sender] of updaterSubscribers) {
      try {
        sender.send(IPC_CHANNELS.updaterEvent, updateEvent);
      } catch {
        updaterSubscribers.delete(id);
      }
    }
  });

  const openRoot = async (
    root: string,
    renderer: RendererIdentity,
  ): Promise<unknown> => {
    const opened = await options.projectEngine.open({ root });
    if (opened.status === "refused") {
      return opened;
    }
    const publicCapability = await capabilities.mint(
      renderer,
      root,
      opened.capability,
      projectId(opened.snapshot),
    );
    return {
      status: opened.status,
      capability: publicCapability,
      snapshot: opened.snapshot,
      diagnostics: opened.diagnostics,
    };
  };

  options.ipcMain.handle(
    IPC_CHANNELS.projectSelectAndOpen,
    handler(async (event) => {
      const renderer = trustedRenderer(event, options);
      const root = await options.dialogs.selectProject();
      if (root === undefined) {
        return {
          status: "refused",
          diagnostics: [
            {
              code: "PROJECT_SELECTION_CANCELLED",
              severity: "info",
              classification: "unavailable",
              relativePath: "",
              action: "No Project was opened",
              mutationAllowed: false,
            },
          ],
        };
      }
      return openRoot(root, renderer);
    }),
  );

  options.ipcMain.handle(
    IPC_CHANNELS.projectCreate,
    handler(async (event, payload) => {
      const renderer = trustedRenderer(event, options);
      const request = projectCreateRequestSchema.parse(payload);
      if (options.lifecycle === undefined) {
        throw new PrivilegedBoundaryError("REQUEST_REJECTED");
      }
      const root = await options.lifecycle.create(request.name);
      if (root === undefined) {
        throw new PrivilegedBoundaryError("PROJECT_SELECTION_CANCELLED");
      }
      return openRoot(root, renderer);
    }),
  );

  options.ipcMain.handle(
    IPC_CHANNELS.projectQuickStart,
    handler(async (event) => {
      const renderer = trustedRenderer(event, options);
      if (options.lifecycle === undefined) {
        throw new PrivilegedBoundaryError("REQUEST_REJECTED");
      }
      return openRoot(await options.lifecycle.quickStart(), renderer);
    }),
  );

  options.ipcMain.handle(
    IPC_CHANNELS.projectPerform,
    handler(async (event, payload) => {
      const renderer = trustedRenderer(event, options);
      const request = projectPerformRequestSchema.parse(payload);
      const authority = await capabilities.resolve(
        request.capability,
        renderer,
      );
      if (isExtendedRendererIntent(request.intent)) {
        if (options.projectEngine.performExtended === undefined) {
          throw new PrivilegedBoundaryError("REQUEST_REJECTED");
        }
        return options.projectEngine.performExtended(
          authority.nativeCapability,
          request.intent,
          { actor: options.actor(renderer), renderer },
        );
      }
      const intent =
        "requestId" in request.intent
          ? { ...request.intent, actor: options.actor(renderer) }
          : request.intent;
      // zod's `.optional()` infers `field?: T | undefined` (see the zod +
      // `exactOptionalPropertyTypes` interaction), which is a stricter
      // shape than Core's plain `field?: T`; the wire schema is otherwise
      // kept in lockstep with `ProjectIntent` field-for-field, matching the
      // same validated-boundary cast already used below for session intents.
      return options.projectEngine.perform(
        authority.nativeCapability,
        intent as ProjectIntent,
      );
    }),
  );

  options.ipcMain.handle(
    IPC_CHANNELS.projectClose,
    handler(async (event, payload) => {
      const renderer = trustedRenderer(event, options);
      const request = projectCapabilityRequestSchema.parse(payload);
      await capabilities.resolve(request.capability, renderer);
      subscriptions.get(request.capability.token)?.abort();
      subscriptions.delete(request.capability.token);
      capabilities.revoke(request.capability);
    }),
  );

  options.ipcMain.handle(
    IPC_CHANNELS.projectSubscribe,
    handler(async (event, payload) => {
      const renderer = trustedRenderer(event, options);
      const request = projectSubscribeRequestSchema.parse(payload);
      const authority = await capabilities.resolve(
        request.capability,
        renderer,
      );
      subscriptions.get(request.capability.token)?.abort();
      const controller = new AbortController();
      subscriptions.set(request.capability.token, controller);
      void (async () => {
        try {
          for await (const notice of options.projectEngine.observe(
            authority.nativeCapability,
            request.after,
            controller.signal,
          )) {
            if (controller.signal.aborted) {
              break;
            }
            event.sender.send(IPC_CHANNELS.projectNotice, {
              capability: request.capability,
              notice,
            });
          }
        } catch {
          // Observation failure is surfaced by a subsequent safe Project query.
        }
      })();
      return undefined;
    }),
  );

  options.ipcMain.handle(
    IPC_CHANNELS.projectUnsubscribe,
    handler(async (event, payload) => {
      const renderer = trustedRenderer(event, options);
      const request = projectCapabilityRequestSchema.parse(payload);
      await capabilities.resolve(request.capability, renderer);
      subscriptions.get(request.capability.token)?.abort();
      subscriptions.delete(request.capability.token);
    }),
  );

  options.ipcMain.handle(
    IPC_CHANNELS.sessionLaunch,
    handler(async (event, payload) => {
      const renderer = trustedRenderer(event, options);
      const request = sessionLaunchRequestSchema.parse(payload);
      const authority = await capabilities.resolve(
        request.projectCapability,
        renderer,
      );
      const result = await options.sessionEngine.launch(
        {
          canonicalRoot: authority.canonicalRoot,
          projectId:
            authority.projectId ??
            (() => {
              throw new PrivilegedBoundaryError("CAPABILITY_STALE");
            })(),
        },
        request.intent as LaunchIntent,
      );
      if (result.ok) {
        sessionOwners.set(result.value.handle.token, renderer);
      }
      return result;
    }),
  );

  options.ipcMain.handle(
    IPC_CHANNELS.sessionAttach,
    handler(async (event, payload) => {
      const renderer = trustedRenderer(event, options);
      const request = sessionHandleRequestSchema.parse(payload);
      const owner = sessionOwners.get(request.handle.token);
      if (owner === undefined || !sameRenderer(owner, renderer)) {
        throw new PrivilegedBoundaryError("SESSION_DENIED");
      }
      const prior = sessionSinks.get(request.handle.token);
      if (prior !== undefined) {
        options.sessionEngine.detach(request.handle, prior);
      }
      const sink: TerminalSink = (terminalEvent) => {
        event.sender.send(IPC_CHANNELS.sessionEvent, {
          handle: request.handle,
          event: terminalEvent,
        });
      };
      sessionSinks.set(request.handle.token, sink);
      return await Promise.resolve(
        options.sessionEngine.attach(request.handle, sink),
      );
    }),
  );

  options.ipcMain.handle(
    IPC_CHANNELS.sessionDetach,
    handler(async (event, payload) => {
      const renderer = trustedRenderer(event, options);
      const request = sessionHandleRequestSchema.parse(payload);
      const owner = sessionOwners.get(request.handle.token);
      if (owner === undefined || !sameRenderer(owner, renderer)) {
        throw new PrivilegedBoundaryError("SESSION_DENIED");
      }
      const sink = sessionSinks.get(request.handle.token);
      if (sink !== undefined) {
        options.sessionEngine.detach(request.handle, sink);
        sessionSinks.delete(request.handle.token);
      }
    }),
  );

  options.ipcMain.handle(
    IPC_CHANNELS.sessionControl,
    handler(async (event, payload) => {
      const renderer = trustedRenderer(event, options);
      const request = sessionControlRequestSchema.parse(payload);
      const owner = sessionOwners.get(request.handle.token);
      if (owner === undefined || !sameRenderer(owner, renderer)) {
        throw new PrivilegedBoundaryError("SESSION_DENIED");
      }
      return options.sessionEngine.control(
        request.handle,
        request.action,
      );
    }),
  );

  options.ipcMain.handle(
    IPC_CHANNELS.systemSelectExportDestination,
    handler(async (event, payload) => {
      const renderer = trustedRenderer(event, options);
      const request = exportDestinationRequestSchema.parse(payload);
      const path = await options.dialogs.selectSaveDestination(request);
      if (path === undefined) {
        return { cancelled: true };
      }
      return {
        cancelled: false,
        grant: fileGrants.mintSaveGrant(renderer, path, request.kind),
      };
    }),
  );

  options.ipcMain.handle(
    IPC_CHANNELS.systemReveal,
    handler(async (event, payload) => {
      const renderer = trustedRenderer(event, options);
      const request = zRevealRequest(payload);
      const path = fileGrants.consumeRevealGrant(request.grant, renderer);
      await options.external.reveal(path);
    }),
  );

  options.ipcMain.handle(
    IPC_CHANNELS.systemOpenExternal,
    handler(async (event, payload) => {
      trustedRenderer(event, options);
      const request = openExternalRequestSchema.parse(payload);
      await options.external.open(request.url);
    }),
  );

  options.ipcMain.handle(
    IPC_CHANNELS.systemWindow,
    handler(async (event, payload) => {
      trustedRenderer(event, options);
      const request = windowActionRequestSchema.parse(payload);
      return options.window.perform(request.action);
    }),
  );

  options.ipcMain.handle(
    IPC_CHANNELS.systemWidgetSupport,
    handler(async (event) => {
      trustedRenderer(event, options);
      return widgetSupport(options.widgetProbe());
    }),
  );

  options.ipcMain.handle(
    IPC_CHANNELS.updaterStatus,
    handler(async (event) => {
      trustedRenderer(event, options);
      updaterSubscribers.set(event.sender.id, event.sender);
      return (
        options.updater?.status() ??
        ({
          state: "disabled",
          reason: "provider_not_configured",
        } satisfies UpdateStatus)
      );
    }),
  );

  options.ipcMain.handle(
    IPC_CHANNELS.updaterCheck,
    handler(async (event) => {
      trustedRenderer(event, options);
      updaterSubscribers.set(event.sender.id, event.sender);
      await options.updater?.check();
      return (
        options.updater?.status() ??
        ({
          state: "disabled",
          reason: "provider_not_configured",
        } satisfies UpdateStatus)
      );
    }),
  );

  options.ipcMain.handle(
    IPC_CHANNELS.updaterInstall,
    handler(async (event) => {
      trustedRenderer(event, options);
      await options.updater?.install();
    }),
  );

  options.ipcMain.handle(
    IPC_CHANNELS.updaterRestartLater,
    handler(async (event) => {
      trustedRenderer(event, options);
      options.updater?.restartLater();
    }),
  );

  options.ipcMain.handle(
    IPC_CHANNELS.updaterDismiss,
    handler(async (event) => {
      trustedRenderer(event, options);
      options.updater?.dismiss();
    }),
  );
}

function zRevealRequest(payload: unknown): { grant: { token: string } } {
  if (
    typeof payload !== "object" ||
    payload === null ||
    !("grant" in payload)
  ) {
    throw new PrivilegedBoundaryError("INVALID_REQUEST");
  }
  return { grant: opaqueTokenSchema.parse(payload.grant) };
}

export type { ResolvedProjectAuthority };
