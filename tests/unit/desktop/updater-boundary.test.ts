import { describe, expect, it, vi } from "vitest";

import { SecureUpdaterBoundary } from "@desktop/main/updater-boundary";

describe("SecureUpdaterBoundary", () => {
  it("is disabled when no trusted build-time provider is configured", async () => {
    const check = vi.fn();
    const updater = new SecureUpdaterBoundary({
      packaged: true,
      trustedProviderHosts: ["updates.openkanban.example"],
      driver: { check, install: vi.fn() },
    });

    expect(updater.status()).toEqual({
      state: "disabled",
      reason: "provider_not_configured",
    });
    await updater.check();
    expect(check).not.toHaveBeenCalled();
  });

  it("checks only a trusted HTTPS provider and explicitly forbids downgrades", async () => {
    const check = vi.fn().mockResolvedValue({ version: "1.2.0" });
    const updater = new SecureUpdaterBoundary({
      packaged: true,
      providerUrl: "https://updates.openkanban.example/stable",
      trustedProviderHosts: ["updates.openkanban.example"],
      driver: { check, install: vi.fn() },
    });

    await updater.check();
    expect(check).toHaveBeenCalledWith({
      providerUrl: "https://updates.openkanban.example/stable",
      allowDowngrade: false,
    });
    expect(updater.status()).toEqual({
      state: "available",
      version: "1.2.0",
    });
  });

  it("installs when an update is available after a successful check", async () => {
    const install = vi.fn().mockResolvedValue(undefined);
    const updater = new SecureUpdaterBoundary({
      packaged: true,
      providerUrl: "https://updates.openkanban.example/stable",
      trustedProviderHosts: ["updates.openkanban.example"],
      driver: {
        check: vi.fn().mockResolvedValue({ version: "1.2.0" }),
        install,
      },
    });

    await updater.check();
    await updater.install();
    expect(install).toHaveBeenCalledOnce();
    expect(updater.status()).toEqual({
      state: "ready",
      version: "1.2.0",
    });
  });

  it("treats an up-to-date driver response as idle, not failed", async () => {
    const updater = new SecureUpdaterBoundary({
      packaged: true,
      providerUrl: "https://updates.openkanban.example/stable",
      trustedProviderHosts: ["updates.openkanban.example"],
      driver: {
        check: vi.fn().mockRejectedValue(
          Object.assign(new Error("NO_UPDATE_AVAILABLE"), {
            code: "NO_UPDATE_AVAILABLE",
          }),
        ),
        install: vi.fn(),
      },
    });

    await updater.check();
    expect(updater.status()).toEqual({ state: "idle" });
  });

  it("returns a structured failure without leaking driver details", async () => {
    const updater = new SecureUpdaterBoundary({
      packaged: true,
      providerUrl: "https://updates.openkanban.example/stable",
      trustedProviderHosts: ["updates.openkanban.example"],
      driver: {
        check: vi
          .fn()
          .mockRejectedValue(new Error("secret path C:\\release\\key.pem")),
        install: vi.fn(),
      },
    });

    await updater.check();
    expect(updater.status()).toEqual({
      state: "failed",
      error: { code: "UPDATE_CHECK_FAILED", retryable: true },
    });
    expect(JSON.stringify(updater.status())).not.toContain("key.pem");
  });
});
