import { stat } from "node:fs/promises";
import { pathToFileURL } from "node:url";

import { resolveContainedExistingPath } from "./path-security";

export async function resolveAppResource(
  rendererRoot: string,
  requestUrl: string,
): Promise<string> {
  const url = new URL(requestUrl);
  if (
    url.protocol !== "app:" ||
    url.hostname !== "open-kanban" ||
    url.username !== "" ||
    url.password !== "" ||
    url.port !== ""
  ) {
    throw new Error("INVALID_APP_RESOURCE");
  }
  const decoded = decodeURIComponent(url.pathname);
  const relativePath = decoded === "/" || decoded === "" ? "/index.html" : decoded;
  const segments = relativePath.slice(1).split("/");
  if (segments.some((segment) => segment.length === 0)) {
    throw new Error("INVALID_APP_RESOURCE");
  }
  const resource = await resolveContainedExistingPath(rendererRoot, segments);
  if (!(await stat(resource)).isFile()) {
    throw new Error("INVALID_APP_RESOURCE");
  }
  return resource;
}

export interface ProtocolRequest {
  readonly url: string;
}

export interface ProtocolPort {
  handle(
    scheme: "app",
    handler: (request: ProtocolRequest) => Promise<Response>,
  ): void;
}

export interface ProtocolNetworkPort {
  fetch(url: string): Promise<Response>;
}

export function registerApplicationProtocol(
  protocol: ProtocolPort,
  network: ProtocolNetworkPort,
  rendererRoot: string,
): void {
  protocol.handle("app", async (request) => {
    try {
      const resource = await resolveAppResource(rendererRoot, request.url);
      return network.fetch(pathToFileURL(resource).toString());
    } catch {
      return new Response(null, {
        status: 404,
        headers: { "Cache-Control": "no-store" },
      });
    }
  });
}
