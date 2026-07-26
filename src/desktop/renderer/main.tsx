import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { OpenKanbanApp } from "./app/OpenKanbanApp";
import { createBridgeRendererClient } from "./app/bridgeClient";
import { createDemoRendererClient } from "./demo/demo-client";
import type { RendererClient } from "./types";

import "./styles.css";

function resolveClient(): RendererClient | null {
  if (typeof window !== "undefined" && window.openKanban) {
    return createBridgeRendererClient(window.openKanban);
  }
  if (
    import.meta.env.DEV &&
    import.meta.env["VITE_USE_DEMO_CLIENT"] === "true"
  ) {
    return createDemoRendererClient({ startOpen: true });
  }
  return null;
}

function BridgeUnavailable() {
  return (
    <main className="launcher">
      <section className="launcher-state launcher-error" role="alert">
        <p className="status-chip status-chip--danger">BRIDGE UNAVAILABLE</p>
        <h2>Open Kanban can&apos;t start</h2>
        <p>
          This window has no privileged desktop bridge, and demo mode is off.
          Launch Open Kanban through the packaged desktop app, or run the dev
          server with <code>VITE_USE_DEMO_CLIENT=true</code>.
        </p>
      </section>
    </main>
  );
}

const container = document.getElementById("root");
if (!container) {
  throw new Error("Open Kanban root element was not found.");
}

const client = resolveClient();

createRoot(container).render(
  <StrictMode>
    {client ? <OpenKanbanApp client={client} /> : <BridgeUnavailable />}
  </StrictMode>,
);
