import { describe, expect, it } from "vitest";

import {
  contentSecurityPolicy,
  isAllowedExternalUrl,
  isInternalNavigation,
  secureWebPreferences,
} from "@desktop/main/electron-security";

describe("Electron security policy", () => {
  it("uses a sandboxed isolated renderer without Node.js authority", () => {
    expect(secureWebPreferences("C:\\app\\preload.cjs")).toMatchObject({
      preload: "C:\\app\\preload.cjs",
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    });
  });

  it("keeps production CSP network-silent and blocks unsafe external schemes", () => {
    const policy = contentSecurityPolicy(false);
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("connect-src 'self'");
    expect(policy).not.toContain("ws:");
    expect(policy).not.toContain("file:");
    expect(isAllowedExternalUrl("https://openkanban.example/help")).toBe(true);
    expect(isAllowedExternalUrl("mailto:security@openkanban.example")).toBe(
      true,
    );
    expect(isAllowedExternalUrl("javascript:alert(1)")).toBe(false);
    expect(isAllowedExternalUrl("file:///C:/Windows/win.ini")).toBe(false);
  });

  it("allows navigation only within the application origin", () => {
    expect(
      isInternalNavigation("app://open-kanban/settings", undefined),
    ).toBe(true);
    expect(
      isInternalNavigation("app://attacker/settings", undefined),
    ).toBe(false);
    expect(
      isInternalNavigation(
        "http://127.0.0.1:5173/board",
        "http://127.0.0.1:5173",
      ),
    ).toBe(true);
  });
});
