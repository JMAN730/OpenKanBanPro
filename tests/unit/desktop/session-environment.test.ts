import { describe, expect, it } from "vitest";

import {
  buildLiveSessionEnvironment,
  filterEnvironmentForPersistence,
} from "@desktop/main/session-environment";

describe("Session environment policy", () => {
  it("keeps credentials live for the child but excludes them from persisted state", () => {
    const live = buildLiveSessionEnvironment(
      {
        PATH: "C:\\Tools",
        API_TOKEN: "top-secret",
        UNRELATED: "not-needed",
      },
      {
        projectId: "project-fingerprint",
        sessionId: "session-1",
        memberId: "member-1",
      },
    );

    expect(live["API_TOKEN"]).toBe("top-secret");
    expect(live["OPEN_KANBAN_SESSION_ID"]).toBe("session-1");

    const persisted = filterEnvironmentForPersistence(live);
    expect(persisted.values).toEqual({
      OPEN_KANBAN_MEMBER_ID: "member-1",
      OPEN_KANBAN_PROJECT_ID: "project-fingerprint",
      OPEN_KANBAN_SESSION_ID: "session-1",
      PATH: "C:\\Tools",
    });
    expect(persisted.dropped["API_TOKEN"]).toBe("secret-name");
    expect(JSON.stringify(persisted.dropped)).not.toContain("top-secret");
  });

  it("does not let Project data disable built-in secret filtering", () => {
    const persisted = filterEnvironmentForPersistence(
      {
        PATH: "/bin",
        COOKIE: "secret",
        CUSTOM_SAFE: "value",
      },
      {
        allow: ["CUSTOM_*", "COOKIE"],
        deny: [],
        disableBuiltInDeny: true,
      },
    );

    expect(persisted.values).toEqual({
      CUSTOM_SAFE: "value",
      PATH: "/bin",
    });
    expect(persisted.dropped["COOKIE"]).toBe("secret-name");
    expect(persisted.warnings).toContain(
      "Project policy cannot disable built-in secret filtering",
    );
  });
});
