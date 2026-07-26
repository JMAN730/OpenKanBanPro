import { useCallback, useEffect, useRef, useState } from "react";

import type {
  BootstrapResult,
  ProjectIntent,
  ProjectOpenResult,
  ProjectSnapshot,
  RendererClient,
  SafeError,
} from "../types";

type Phase = "booting" | "launcher" | "loading" | "project" | "error";

export interface ProjectController {
  phase: Phase;
  snapshot: ProjectSnapshot | null;
  error: SafeError | null;
  recents: BootstrapResult["recents"];
  resumableQuickStart: boolean;
  open: () => Promise<void>;
  create: (name: string) => Promise<void>;
  quickStart: () => Promise<void>;
  close: () => Promise<void>;
  retry: () => void;
  cancelLoad: () => Promise<void>;
  perform: (
    intent: ProjectIntent,
  ) => Promise<{ ok: boolean; message: string | null }>;
}

export function useProjectController(
  client: RendererClient,
): ProjectController {
  const [phase, setPhase] = useState<Phase>("booting");
  const [snapshot, setSnapshot] = useState<ProjectSnapshot | null>(null);
  const [error, setError] = useState<SafeError | null>(null);
  const [recents, setRecents] = useState<BootstrapResult["recents"]>([]);
  const [resumableQuickStart, setResumableQuickStart] = useState(false);
  const subscriptionRef = useRef<(() => void) | null>(null);

  const attach = useCallback(
    (next: ProjectSnapshot): void => {
      subscriptionRef.current?.();
      setSnapshot(next);
      setPhase("project");
      setError(null);
      subscriptionRef.current = client.project.subscribe(
        { capability: next.capability, after: next.cursor },
        (notice) => {
          setSnapshot((current) =>
            current && notice.cursor >= current.cursor
              ? notice.snapshot
              : current,
          );
        },
      );
    },
    [client],
  );

  useEffect(() => {
    let alive = true;
    void client.project.bootstrap().then((result) => {
      if (!alive) return;
      setRecents(result.recents);
      setResumableQuickStart(result.resumableQuickStart);
      if (result.active) attach(result.active);
      else setPhase("launcher");
    });
    return () => {
      alive = false;
      subscriptionRef.current?.();
    };
  }, [attach, client]);

  useEffect(() => {
    if (!snapshot) return;
    const root = document.documentElement;
    const preferred =
      snapshot.settings.theme === "system"
        ? globalThis.matchMedia?.("(prefers-color-scheme: light)").matches
          ? "light"
          : "dark"
        : snapshot.settings.theme;
    root.dataset["theme"] = preferred;
    root.dataset["accent"] = snapshot.settings.accent;
    root.dataset["density"] = snapshot.settings.density;
    root.dataset["contrast"] = snapshot.settings.highContrast
      ? "high"
      : "normal";
    root.dataset["motion"] = snapshot.settings.reduceMotion
      ? "reduced"
      : "full";
    root.lang = snapshot.settings.locale;
    root.dir = "ltr";
  }, [snapshot]);

  const acceptOpen = useCallback(
    (result: ProjectOpenResult): void => {
      if (result.status === "ok") {
        attach(result.snapshot);
      } else if (result.status === "error") {
        setError(result.error);
        setPhase("error");
      } else {
        setPhase("launcher");
      }
    },
    [attach],
  );

  const runOpen = useCallback(
    async (operation: () => Promise<ProjectOpenResult>): Promise<void> => {
      setPhase("loading");
      setError(null);
      acceptOpen(await operation());
    },
    [acceptOpen],
  );

  const open = useCallback(
    () => runOpen(() => client.project.selectAndOpen()),
    [client, runOpen],
  );

  const create = useCallback(
    (name: string) => runOpen(() => client.project.create(name)),
    [client, runOpen],
  );

  const quickStart = useCallback(
    () => runOpen(() => client.project.quickStart()),
    [client, runOpen],
  );

  const close = useCallback(async (): Promise<void> => {
    if (snapshot) {
      await client.project.close({ capability: snapshot.capability });
    }
    subscriptionRef.current?.();
    subscriptionRef.current = null;
    setSnapshot(null);
    setPhase("launcher");
    setError(null);
  }, [client, snapshot]);

  const cancelLoad = useCallback(async (): Promise<void> => {
    await client.project.cancelLoad();
    setPhase("launcher");
  }, [client]);

  const perform = useCallback(
    async (
      intent: ProjectIntent,
    ): Promise<{ ok: boolean; message: string | null }> => {
      if (!snapshot) return { ok: false, message: "No project is open." };
      const outcome = await client.project.perform({
        capability: snapshot.capability,
        intent,
      });
      if (outcome.status === "ok") {
        if (outcome.snapshot) setSnapshot(outcome.snapshot);
        return { ok: true, message: outcome.message ?? null };
      }
      if (outcome.status === "cancelled") return { ok: false, message: null };
      setError(outcome.error);
      return { ok: false, message: outcome.error.message };
    },
    [client, snapshot],
  );

  return {
    phase,
    snapshot,
    error,
    recents,
    resumableQuickStart,
    open,
    create,
    quickStart,
    close,
    retry: () => {
      setError(null);
      setPhase("launcher");
    },
    cancelLoad,
    perform,
  };
}
