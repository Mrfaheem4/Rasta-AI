import { contextBridge, ipcRenderer } from "electron";
import { type BackendInfo, type BridgeRequest, type BridgeResponse, type GeminiResult, type RastaBridge, channels } from "../shared/Bridge";

// Only these calls cross into the renderer. HTTP to the backend happens in the main process.
// A new Gemini key can go in through geminiSetup; no call returns a saved one.
const bridge: RastaBridge = {
  request: (request: BridgeRequest) => ipcRenderer.invoke(channels.request, request) as Promise<BridgeResponse>,
  backendInfo: () => ipcRenderer.invoke(channels.backendInfo) as Promise<BackendInfo>,
  geminiStatus: (withModels) => ipcRenderer.invoke(channels.geminiStatus, withModels) as Promise<GeminiResult>,
  geminiSetup: (setup) => ipcRenderer.invoke(channels.geminiSetup, setup) as Promise<GeminiResult>,
  geminiRemove: () => ipcRenderer.invoke(channels.geminiRemove) as Promise<GeminiResult>,
};

contextBridge.exposeInMainWorld("rasta", bridge);
