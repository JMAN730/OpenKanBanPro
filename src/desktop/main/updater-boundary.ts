export interface UpdateDriver {
  check(input: {
    readonly providerUrl: string;
    readonly allowDowngrade: false;
  }): Promise<{ readonly version: string }>;
  install(): Promise<void>;
}

export type UpdateStatus =
  | Readonly<{
      state: "disabled";
      reason:
        | "development_build"
        | "provider_not_configured"
        | "provider_not_trusted";
    }>
  | Readonly<{ state: "idle" | "checking" | "dismissed" }>
  | Readonly<{ state: "available" | "ready"; version: string }>
  | Readonly<{
      state: "failed";
      error: Readonly<{
        code: "UPDATE_CHECK_FAILED" | "UPDATE_INSTALL_FAILED";
        retryable: boolean;
      }>;
    }>;

export type UpdateEvent =
  | Readonly<{ type: "status"; status: UpdateStatus }>
  | Readonly<{ type: "update-ready"; version: string }>
  | Readonly<{ type: "restart-later"; version: string }>
  | Readonly<{ type: "dismissed" }>;

export interface SecureUpdaterOptions {
  readonly packaged: boolean;
  readonly providerUrl?: string;
  readonly trustedProviderHosts: readonly string[];
  readonly driver: UpdateDriver;
}

function resolveProvider(
  options: SecureUpdaterOptions,
):
  | { readonly ok: true; readonly url: string }
  | { readonly ok: false; readonly status: UpdateStatus } {
  if (!options.packaged) {
    return {
      ok: false,
      status: { state: "disabled", reason: "development_build" },
    };
  }
  if (options.providerUrl === undefined || options.providerUrl.length === 0) {
    return {
      ok: false,
      status: { state: "disabled", reason: "provider_not_configured" },
    };
  }
  try {
    const provider = new URL(options.providerUrl);
    const trustedHosts = new Set(
      options.trustedProviderHosts.map((host) => host.toLowerCase()),
    );
    if (
      provider.protocol !== "https:" ||
      provider.username !== "" ||
      provider.password !== "" ||
      provider.search !== "" ||
      provider.hash !== "" ||
      !trustedHosts.has(provider.hostname.toLowerCase())
    ) {
      return {
        ok: false,
        status: { state: "disabled", reason: "provider_not_trusted" },
      };
    }
    return { ok: true, url: provider.toString().replace(/\/$/, "") };
  } catch {
    return {
      ok: false,
      status: { state: "disabled", reason: "provider_not_trusted" },
    };
  }
}

export class SecureUpdaterBoundary {
  readonly #driver: UpdateDriver;
  readonly #provider: ReturnType<typeof resolveProvider>;
  readonly #subscribers = new Set<(event: UpdateEvent) => void>();
  #status: UpdateStatus;

  public constructor(options: SecureUpdaterOptions) {
    this.#driver = options.driver;
    this.#provider = resolveProvider(options);
    this.#status = this.#provider.ok
      ? { state: "idle" }
      : this.#provider.status;
  }

  public status(): UpdateStatus {
    return this.#status;
  }

  public subscribe(listener: (event: UpdateEvent) => void): () => void {
    this.#subscribers.add(listener);
    return () => this.#subscribers.delete(listener);
  }

  public async check(): Promise<void> {
    if (!this.#provider.ok) {
      return;
    }
    this.#setStatus({ state: "checking" });
    try {
      const result = await this.#driver.check({
        providerUrl: this.#provider.url,
        allowDowngrade: false,
      });
      const version =
        typeof result.version === "string" && result.version.length <= 128
          ? result.version
          : "unknown";
      this.#setStatus({ state: "available", version });
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "NO_UPDATE_AVAILABLE"
      ) {
        this.#setStatus({ state: "idle" });
        return;
      }
      this.#setStatus({
        state: "failed",
        error: { code: "UPDATE_CHECK_FAILED", retryable: true },
      });
    }
  }

  public markDownloaded(version: string): void {
    if (!this.#provider.ok || version.length === 0 || version.length > 128) {
      return;
    }
    this.#setStatus({ state: "ready", version });
    this.#emit({ type: "update-ready", version });
  }

  public restartLater(): void {
    if (this.#status.state === "ready") {
      this.#emit({ type: "restart-later", version: this.#status.version });
    }
  }

  public dismiss(): void {
    if (this.#provider.ok) {
      this.#setStatus({ state: "dismissed" });
      this.#emit({ type: "dismissed" });
    }
  }

  public async install(): Promise<void> {
    if (this.#status.state !== "ready" && this.#status.state !== "available") {
      return;
    }
    try {
      await this.#driver.install();
      if (this.#status.state === "available") {
        this.markDownloaded(this.#status.version);
      }
    } catch {
      this.#setStatus({
        state: "failed",
        error: { code: "UPDATE_INSTALL_FAILED", retryable: true },
      });
    }
  }

  #setStatus(status: UpdateStatus): void {
    this.#status = Object.freeze(status);
    this.#emit({ type: "status", status: this.#status });
  }

  #emit(event: UpdateEvent): void {
    for (const subscriber of this.#subscribers) {
      try {
        subscriber(event);
      } catch {
        this.#subscribers.delete(subscriber);
      }
    }
  }
}
