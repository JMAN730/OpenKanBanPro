import { join } from "node:path";

import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  net,
  protocol,
  session,
  shell,
} from "electron";

import { createProjectEngine } from "../../core";
import { ApplicationService } from "./application-service";
import { registerApplicationProtocol } from "./app-protocol";
import {
  contentSecurityPolicy,
  hardenWebContents,
  isAllowedExternalUrl,
  secureWebPreferences,
} from "./electron-security";
import { FileGrantRegistry } from "./file-grant-registry";
import { registerPrivilegedIpc } from "./ipc-host";
import { nodePtyFactory } from "./node-pty-adapter";
import {
  initializeProjectDirectory,
  SecureProjectLifecycle,
} from "./project-lifecycle";
import { RuntimeDetector } from "./runtime-detection";
import { TrustedRuntimeAuthority } from "./runtime-authority";
import { SessionEngine } from "./session-engine";
import { SecureUpdaterBoundary } from "./updater-boundary";
import { GenericProviderUpdateDriver } from "./updater-driver";

const APP_PROTOCOL_SCHEME = "app";
const DEEP_LINK_SCHEME = "openkanban";

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_PROTOCOL_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: false,
      stream: true,
    },
  },
]);

function devServerUrl(): string | undefined {
  const raw = process.env["OPEN_KANBAN_DEV_SERVER_URL"];
  return raw === undefined || raw.length === 0 ? undefined : raw;
}

function readTrustedHosts(value: string | undefined): readonly string[] {
  return (value ?? "")
    .split(",")
    .map((host) => host.trim())
    .filter((host) => host.length > 0);
}

async function pickDirectory(
  window: BrowserWindow,
): Promise<string | undefined> {
  const result = await dialog.showOpenDialog(window, {
    properties: ["openDirectory", "createDirectory"],
  });
  return result.canceled ? undefined : result.filePaths[0];
}

interface MainWindowContext {
  readonly window: BrowserWindow;
  readonly developmentOrigin: string | undefined;
}

async function createMainWindow(): Promise<MainWindowContext> {
  const devServer = devServerUrl();
  const development = devServer !== undefined;
  const developmentOrigin =
    devServer === undefined ? undefined : new URL(devServer).origin;

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        "Content-Security-Policy": [contentSecurityPolicy(development)],
      },
    });
  });

  const window = new BrowserWindow({
    width: 1_280,
    height: 800,
    minWidth: 800,
    minHeight: 560,
    show: false,
    autoHideMenuBar: true,
    webPreferences: secureWebPreferences(
      join(__dirname, "..", "preload", "preload.cjs"),
      development,
    ),
  });

  hardenWebContents(
    window.webContents,
    async (url) => {
      await shell.openExternal(url);
    },
    developmentOrigin,
  );

  window.once("ready-to-show", () => window.show());

  if (development) {
    await window.loadURL(devServer);
  } else {
    await window.loadURL("app://open-kanban/index.html");
  }

  return { window, developmentOrigin };
}

async function main(): Promise<void> {
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }

  if (!app.isDefaultProtocolClient(DEEP_LINK_SCHEME)) {
    app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME);
  }

  await app.whenReady();

  const rendererRoot = join(__dirname, "..", "renderer");
  registerApplicationProtocol(
    protocol,
    { fetch: async (url) => net.fetch(url) },
    rendererRoot,
  );

  const { window: mainWindow, developmentOrigin } = await createMainWindow();

  app.on("second-instance", () => {
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.focus();
  });
  // Deep-link URLs (`openkanban://...`) reach the OS handler here. Forwarding
  // them into the renderer needs a typed IPC channel in `shared/contracts.ts`
  // (out of scope for this change; see the wiring summary "Gaps" note).
  app.on("open-url", (event) => {
    event.preventDefault();
  });

  const sessionEngine = new SessionEngine({
    ptyFactory: nodePtyFactory,
    runtimeAuthority: new TrustedRuntimeAuthority({
      detector: new RuntimeDetector(),
    }),
  });

  const fileGrants = new FileGrantRegistry();
  const engine = createProjectEngine({
    recoveryStoreRoot: join(app.getPath("userData"), "recovery"),
  });

  const lifecycle = new SecureProjectLifecycle({
    userDataRoot: app.getPath("userData"),
    initializer: initializeProjectDirectory,
    selectParent: async () => pickDirectory(mainWindow),
  });

  const projectEngine = new ApplicationService({
    engine,
    fileGrants,
    lifecycle,
    attachmentDialog: {
      selectFile: async () => {
        const result = await dialog.showOpenDialog(mainWindow, {
          properties: ["openFile"],
        });
        const selected = result.canceled ? undefined : result.filePaths[0];
        if (selected === undefined) {
          return undefined;
        }
        const basename = selected.replace(/^.*[/\\]/u, "");
        return {
          path: selected,
          filename: basename,
          mimeType: "application/octet-stream",
        };
      },
    },
  });

  const providerUrl = process.env["OPEN_KANBAN_UPDATE_BASE_URL"];
  const updater = new SecureUpdaterBoundary({
    packaged: app.isPackaged,
    ...(providerUrl === undefined ? {} : { providerUrl }),
    trustedProviderHosts: readTrustedHosts(
      process.env["OPEN_KANBAN_UPDATE_TRUSTED_HOSTS"],
    ),
    driver: new GenericProviderUpdateDriver({
      currentVersion: app.getVersion(),
      downloadDirectory: app.getPath("temp"),
      openInstaller: async (filePath) => {
        const failure = await shell.openPath(filePath);
        if (failure.length > 0) {
          throw new Error("UPDATE_INSTALLER_LAUNCH_FAILED");
        }
      },
    }),
  });

  registerPrivilegedIpc({
    ipcMain,
    projectEngine,
    fileGrants,
    dialogs: {
      selectProject: async () => pickDirectory(mainWindow),
      selectSaveDestination: async (input) => {
        const result = await dialog.showSaveDialog(mainWindow, {
          defaultPath: input.suggestedName,
        });
        return result.canceled ? undefined : result.filePath;
      },
    },
    lifecycle,
    actor: () => ({ machineId: `machine_${process.platform}` }),
    allowedWebContents: (id) => id === mainWindow.webContents.id,
    ...(developmentOrigin === undefined
      ? {}
      : { allowedDevelopmentOrigin: developmentOrigin }),
    sessionEngine,
    external: {
      open: async (url) => {
        if (isAllowedExternalUrl(url)) {
          await shell.openExternal(url);
        }
      },
      reveal: (path) => {
        shell.showItemInFolder(path);
        return Promise.resolve();
      },
    },
    window: {
      perform: (action) => {
        switch (action) {
          case "close": {
            mainWindow.close();
            return Promise.resolve(undefined);
          }
          case "minimize": {
            mainWindow.minimize();
            return Promise.resolve(undefined);
          }
          case "toggle-maximize": {
            if (mainWindow.isMaximized()) {
              mainWindow.unmaximize();
            } else {
              mainWindow.maximize();
            }
            return Promise.resolve(undefined);
          }
          case "toggle-full-screen": {
            mainWindow.setFullScreen(!mainWindow.isFullScreen());
            return Promise.resolve(undefined);
          }
          case "zoom-in": {
            mainWindow.webContents.setZoomLevel(
              mainWindow.webContents.getZoomLevel() + 0.5,
            );
            return Promise.resolve(undefined);
          }
          case "zoom-out": {
            mainWindow.webContents.setZoomLevel(
              mainWindow.webContents.getZoomLevel() - 0.5,
            );
            return Promise.resolve(undefined);
          }
          case "zoom-reset": {
            mainWindow.webContents.setZoomLevel(0);
            return Promise.resolve(undefined);
          }
          default: {
            return Promise.resolve(undefined);
          }
        }
      },
    },
    widgetProbe: () => ({
      platform: process.platform,
      packaged: app.isPackaged,
    }),
    updater,
  });

  let shuttingDown = false;
  app.on("before-quit", (event) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    event.preventDefault();
    void sessionEngine.shutdown().finally(() => app.exit(0));
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });
}

void main();
