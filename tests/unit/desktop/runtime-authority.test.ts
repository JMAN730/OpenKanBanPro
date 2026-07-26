import { describe, expect, it, vi } from "vitest";

import {
  RuntimeGrantRegistry,
  TrustedRuntimeAuthority,
} from "@desktop/main/runtime-authority";

describe("TrustedRuntimeAuthority", () => {
  it("requires explicit operator confirmation before launching a plain shell", async () => {
    const authority = new TrustedRuntimeAuthority({
      detector: { detect: vi.fn() },
      platform: "linux",
      environment: { SHELL: "/bin/zsh" },
    });
    const project = { canonicalRoot: "/project", projectId: "project-id" };

    await expect(
      authority.resolve(project, { runtimeId: "plain-shell" }),
    ).rejects.toThrowError("PLAIN_SHELL_CONFIRMATION_REQUIRED");
    await expect(
      authority.resolve(project, {
        runtimeId: "plain-shell",
        operatorConfirmedPlainShell: true,
      }),
    ).resolves.toEqual({
      executable: "/bin/zsh",
      arguments: [],
      runtimeId: "plain-shell",
    });
  });

  it("binds a custom-runtime grant to Project identity and configuration hash", async () => {
    const grants = new RuntimeGrantRegistry();
    const grant = grants.mint({
      projectId: "project-a",
      runtimeId: "custom-reviewer",
      configurationHash: "sha256:abc",
      executable: "/opt/reviewer",
      arguments: ["--interactive"],
    });
    const authority = new TrustedRuntimeAuthority({
      detector: { detect: vi.fn() },
      grants,
      platform: "linux",
    });

    await expect(
      authority.resolve(
        { canonicalRoot: "/project", projectId: "project-b" },
        {
          runtimeId: "custom-reviewer",
          runtimeGrant: {
            token: grant.token,
            configurationHash: "sha256:abc",
          },
        },
      ),
    ).rejects.toThrowError("CUSTOM_RUNTIME_GRANT_DENIED");

    await expect(
      authority.resolve(
        { canonicalRoot: "/project", projectId: "project-a" },
        {
          runtimeId: "custom-reviewer",
          runtimeGrant: {
            token: grant.token,
            configurationHash: "sha256:abc",
          },
        },
      ),
    ).resolves.toEqual({
      executable: "/opt/reviewer",
      arguments: ["--interactive"],
      runtimeId: "custom-reviewer",
    });
  });
});
