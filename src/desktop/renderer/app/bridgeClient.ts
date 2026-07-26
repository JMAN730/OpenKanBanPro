import type { OpenKanbanApi } from "../../shared/api";
import type {
  BootstrapResult,
  ProjectCapability,
  ProjectOutcome,
  RendererClient,
  SafeError,
} from "../types";

/**
 * Adapts the privileged `window.openKanban` bridge (defined by
 * `src/desktop/shared/api.ts`) to the renderer's `RendererClient` contract.
 *
 * `src/desktop/shared/contracts.ts` now exposes a `RendererProjectIntent`
 * union that is field-for-field aligned with Core's `ProjectIntent` for
 * ticket/member/session/conflict mutations, plus renderer-only intents
 * (`search.query`, `ticket.export`/`project.export`/`team.export`,
 * `attachment.selectAndAttach`) served by `ApplicationService` on the main
 * process. That is a lower-level project model (see
 * `src/core/model/types.ts`) than the one the renderer views require (no
 * `ProjectSettings`, sprints/epics/runtimes/notifications/profiles, and a
 * richer per-mutation `ProjectIntent` shape here in `../types.ts`).
 * Translating between the two remains a distinct feature: it needs design
 * decisions this task did not make (e.g. how the renderer mints new Ticket
 * ids/ranks, how it tracks the optimistic-concurrency hash/revision each
 * Core mutation requires, and how UI-only `ProjectSettings` map onto Core's
 * persisted Board). Rather than fabricate those, this adapter still only
 * wires through the operations that already line up (window/system chrome,
 * capability close, export-destination/reveal grants) and fails *safely*
 * and legibly for the rest instead of guessing. Project mutation/session
 * support should be completed once that snapshot/intent translator exists.
 */

const NOT_YET_WIRED: SafeError = {
  code: "UNAVAILABLE",
  title: "This build can't reach that data yet",
  message:
    "The desktop bridge is connected, but the production data adapter for this " +
    "action hasn't shipped yet. No Project data was read or changed.",
  correlationId: "bridge-adapter-not-implemented",
};

function unavailableOutcome(): ProjectOutcome {
  return { status: "rejected", error: NOT_YET_WIRED };
}

export function createBridgeRendererClient(
  bridge: OpenKanbanApi,
): RendererClient {
  return {
    version: 1,
    project: {
      async bootstrap(): Promise<BootstrapResult> {
        // The shared contract has no bootstrap/recents channel yet, so the
        // launcher always starts fresh rather than guessing at persisted state.
        return Promise.resolve({
          active: null,
          recents: [],
          resumableQuickStart: false,
        });
      },
      selectAndOpen() {
        return Promise.resolve({ status: "error", error: NOT_YET_WIRED });
      },
      create() {
        return Promise.resolve({ status: "error", error: NOT_YET_WIRED });
      },
      quickStart() {
        return Promise.resolve({ status: "error", error: NOT_YET_WIRED });
      },
      async cancelLoad(): Promise<void> {},
      async close(input: { capability: ProjectCapability }): Promise<void> {
        await bridge.project.close(input);
      },
      perform(): Promise<ProjectOutcome> {
        return Promise.resolve(unavailableOutcome());
      },
      subscribe(): () => void {
        // No project ever opens through this adapter yet, so there is
        // nothing to subscribe to; return a stable no-op unsubscribe.
        return () => {};
      },
    },
    session: {
      launch() {
        return Promise.resolve({ status: "rejected", error: NOT_YET_WIRED });
      },
      attach(): () => void {
        return () => {};
      },
      control() {
        return Promise.resolve({ status: "rejected", error: NOT_YET_WIRED });
      },
    },
    system: {
      async selectExportDestination(input) {
        const result = await bridge.system.selectExportDestination(
          input as Parameters<
            OpenKanbanApi["system"]["selectExportDestination"]
          >[0],
        );
        if (
          typeof result === "object" &&
          result !== null &&
          "cancelled" in result &&
          result.cancelled === false &&
          "grant" in result
        ) {
          return { status: "ok", grant: result.grant as ProjectCapability };
        }
        return { status: "cancelled" };
      },
      async reveal(input): Promise<{ status: "ok" }> {
        await bridge.system.reveal(input);
        return { status: "ok" };
      },
      async openExternal(input) {
        try {
          await bridge.system.openExternal(input);
          return { status: "ok" };
        } catch {
          return { status: "rejected" };
        }
      },
      async window(input): Promise<void> {
        // The shared contract has no "restore" action (it models
        // maximize/restore as a single toggle); fold it into the toggle.
        const action =
          input.action === "restore" ? "toggle-maximize" : input.action;
        await bridge.system.window({ action });
      },
      async widgetSupport(): Promise<{ supported: boolean; reason: string }> {
        const result = await bridge.system.widgetSupport();
        if (
          typeof result === "object" &&
          result !== null &&
          "supported" in result
        ) {
          const supported = Boolean((result).supported);
          const reason =
            "reason" in result && typeof (result as { reason?: unknown }).reason === "string"
              ? (result as { reason: string }).reason
              : "Supported on this build.";
          return { supported, reason };
        }
        return { supported: false, reason: "Widget capability is unknown." };
      },
    },
  };
}
