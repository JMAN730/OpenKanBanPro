import { contextBridge, ipcRenderer } from "electron";

import { createPreloadBridge } from "./bridge";

const bridge = createPreloadBridge({
  invoke: (channel, payload) =>
    ipcRenderer.invoke(channel, payload) as Promise<unknown>,
  on: (channel, listener) => ipcRenderer.on(channel, listener),
  removeListener: (channel, listener) =>
    ipcRenderer.removeListener(channel, listener),
});

contextBridge.exposeInMainWorld("openKanban", bridge);

