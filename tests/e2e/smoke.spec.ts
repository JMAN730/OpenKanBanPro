import { expect, test } from "@playwright/test";

import {
  closeBuiltApp,
  detectElectronLaunchBlocker,
  launchBuiltApp,
  skipMessage,
} from "./support/electron-app";

/**
 * Malformed or hostile project open is covered in Vitest (not duplicated here):
 * - tests/unit/core/project-engine-open.test.ts (refused roots)
 * - tests/integration/core/project-engine-recovery.test.ts
 * - tests/integration/core/project-engine-corpus.test.ts
 *
 * Accessibility: @axe-core/playwright not added (optional); eslint-plugin-jsx-a11y covers static rules.
 */

test.describe("Open Kanban Electron smoke", () => {
  test.beforeEach(async ({}, testInfo) => {
    const blocker = await detectElectronLaunchBlocker();
    if (blocker) {
      testInfo.skip(true, skipMessage(blocker));
    }
  });

  test("opens a window with the project launcher or main shell", async () => {
    const { app, window, userDataDir } = await launchBuiltApp();
    try {
      await window.waitForLoadState("domcontentloaded");
      const launcher = window.locator("main.launcher");
      const shell = window.locator("header.shell-header");
      await expect(window.getByText("BRIDGE UNAVAILABLE")).not.toBeVisible();
      await expect(launcher.or(shell)).toBeVisible({ timeout: 30_000 });

      const launcherReady = window.getByRole("heading", { name: "Your projects" });
      const shellReady = window.getByRole("button", { name: "Return to projects" });
      await expect(launcherReady.or(shellReady)).toBeVisible({
        timeout: 30_000,
      });
    } finally {
      await closeBuiltApp(app, userDataDir);
    }
  });
});
