import { describe, expect, it } from "vitest";

import {
  parseWidgetActions,
  widgetSupport,
} from "@desktop/main/widget-boundary";

describe("widget privileged boundary", () => {
  it("enables widgets only for a packaged and verified macOS capability", () => {
    expect(
      widgetSupport({
        platform: "darwin",
        packaged: true,
        extensionVerified: true,
        entitlementVerified: true,
      }),
    ).toEqual({ supported: true });
    expect(
      widgetSupport({
        platform: "win32",
        packaged: true,
        extensionVerified: true,
        entitlementVerified: true,
      }),
    ).toEqual({ supported: false, reason: "unsupported_platform" });
  });

  it("accepts only bounded, replay-protected semantic widget actions", () => {
    expect(
      parseWidgetActions([
        {
          version: 1,
          kind: "ticket.move",
          replayId: "01J5XW0Y2J6KFVXAR9W8CE7Y9Q",
          ticketId: "tkt_1",
          columnId: "col_done",
          expectedRevision: 12,
        },
      ]),
    ).toEqual([
      {
        version: 1,
        kind: "ticket.move",
        replayId: "01J5XW0Y2J6KFVXAR9W8CE7Y9Q",
        ticketId: "tkt_1",
        columnId: "col_done",
        expectedRevision: 12,
      },
    ]);

    expect(() =>
      parseWidgetActions([
        {
          version: 1,
          kind: "command.run",
          replayId: "01J5XW0Y2J6KFVXAR9W8CE7Y9Q",
          command: "calc.exe",
        },
      ]),
    ).toThrowError("INVALID_WIDGET_ACTIONS");
  });
});
