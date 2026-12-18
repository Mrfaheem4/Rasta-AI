import { contextBridge, ipcRenderer } from "electron";
import { type BackendInfo, type BridgeRequest, type BridgeResponse, type RastaBridge, channels } from "../shared/Bridge";

// Only these two calls cross into the renderer. HTTP to the backend happens in the main process.
const bridge: RastaBridge = {
  request: (request: BridgeRequest) => ipcRenderer.invoke(channels.request, request) as Promise<BridgeResponse>,
  backendInfo: () => ipcRenderer.invoke(channels.backendInfo) as Promise<BackendInfo>,
};

contextBridge.exposeInMainWorld("rasta", bridge);
