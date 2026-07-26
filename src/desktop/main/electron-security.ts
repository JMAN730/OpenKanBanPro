export interface SecureWebPreferences {
  readonly preload: string;
  readonly sandbox: true;
  readonly contextIsolation: true;
  readonly nodeIntegration: false;
  readonly webSecurity: true;
  readonly allowRunningInsecureContent: false;
  readonly devTools: boolean;
}

export function secureWebPreferences(
  preload: string,
  development = false,
): SecureWebPreferences {
  return Object.freeze({
    preload,
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    webSecurity: true,
    allowRunningInsecureContent: false,
    devTools: development,
  });
}

export function contentSecurityPolicy(development: boolean): string {
  const script = development
    ? "script-src 'self' blob:"
    : "script-src 'self'";
  const connect = development
    ? "connect-src 'self' ws://127.0.0.1:5173"
    : "connect-src 'self'";
  return [
    "default-src 'none'",
    script,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "media-src 'self'",
    "font-src 'self'",
    connect,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "frame-src 'none'",
    "child-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}

export function isInternalNavigation(
  target: string,
  developmentOrigin: string | undefined,
): boolean {
  try {
    const url = new URL(target);
    if (
      url.protocol === "app:" &&
      url.hostname === "open-kanban" &&
      url.username === "" &&
      url.password === "" &&
      url.port === ""
    ) {
      return true;
    }
    return (
      developmentOrigin !== undefined &&
      url.origin === developmentOrigin &&
      (url.protocol === "http:" || url.protocol === "https:")
    );
  } catch {
    return false;
  }
}

export function isAllowedExternalUrl(target: string): boolean {
  if (target.length === 0 || target.length > 2_048) {
    return false;
  }
  try {
    const url = new URL(target);
    if (url.username !== "" || url.password !== "") {
      return false;
    }
    return (
      url.protocol === "https:" || url.protocol === "mailto:"
    );
  } catch {
    return false;
  }
}

export interface NavigationEvent {
  preventDefault(): void;
}

export interface HardenedWebContents {
  setWindowOpenHandler(
    handler: (details: { readonly url: string }) => { action: "deny" },
  ): void;
  on(
    event: "will-navigate" | "will-redirect",
    listener: (navigationEvent: NavigationEvent, url: string) => void,
  ): void;
}

export function hardenWebContents(
  contents: HardenedWebContents,
  openExternal: (url: string) => Promise<void>,
  developmentOrigin?: string,
): void {
  const routeExternal = (url: string): void => {
    if (isAllowedExternalUrl(url)) {
      void openExternal(url).catch(() => undefined);
    }
  };
  contents.setWindowOpenHandler(({ url }) => {
    routeExternal(url);
    return { action: "deny" };
  });
  const navigation = (event: NavigationEvent, url: string): void => {
    if (!isInternalNavigation(url, developmentOrigin)) {
      event.preventDefault();
      routeExternal(url);
    }
  };
  contents.on("will-navigate", navigation);
  contents.on("will-redirect", navigation);
}
