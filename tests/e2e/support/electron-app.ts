import { constants } from "node:fs";
import { access, mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { ElectronApplication, Page } from "@playwright/test";
import { _electron as electron } from "@playwright/test";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "../../..");
export const builtMainEntry = join(repoRoot, "dist/main/main.cjs");
const builtRendererIndex = join(repoRoot, "dist/renderer/index.html");

export type ElectronLaunchSkipReason =
  | "electron-binary-missing"
  | "main-bundle-missing"
  | "renderer-bundle-missing";

export async function detectElectronLaunchBlocker(): Promise<ElectronLaunchSkipReason | null> {
  try {
    const require = createRequire(import.meta.url);
    const electronPath = require("electron") as string;
    await access(electronPath, constants.R_OK);
  } catch {
    return "electron-binary-missing";
  }

  try {
    await access(builtMainEntry, constants.R_OK);
  } catch {
    return "main-bundle-missing";
  }

  try {
    await access(builtRendererIndex, constants.R_OK);
  } catch {
    return "renderer-bundle-missing";
  }

  return null;
}

export function skipMessage(reason: ElectronLaunchSkipReason): string {
  switch (reason) {
    case "electron-binary-missing":
      return "Electron binary unavailable (install devDependencies or skip Electron E2E in CI without electron).";
    case "main-bundle-missing":
      return "Built main entry missing at dist/main/main.cjs; run `npm run build` before `npm run test:e2e`.";
    case "renderer-bundle-missing":
      return "Built renderer missing at dist/renderer/index.html; run `npm run build` before `npm run test:e2e`.";
  }
}

export async function launchBuiltApp(): Promise<{
  app: ElectronApplication;
  window: Page;
  userDataDir: string;
}> {
  const require = createRequire(import.meta.url);
  const electronPath = require("electron") as string;
  const userDataDir = await mkdtemp(join(tmpdir(), "open-kanban-e2e-"));

  const app = await electron.launch({
    executablePath: electronPath,
    cwd: repoRoot,
    args: [`--user-data-dir=${userDataDir}`, builtMainEntry],
  });

  const window = await app.firstWindow();
  return { app, window, userDataDir };
}

export async function closeBuiltApp(
  app: ElectronApplication,
  userDataDir: string,
): Promise<void> {
  await app.close();
  await rm(userDataDir, { recursive: true, force: true });
}
