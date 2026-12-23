import { join } from "node:path";
import { BrowserWindow, Menu, app, dialog, ipcMain, session, shell } from "electron";
import { type BackendInfo, type BridgeRequest, type BridgeResponse, type GeminiSetup, channels } from "../shared/Bridge";
import { Backend, BackendError } from "./Backend";
import { GeminiKey } from "./Gemini";
import { splashHtml } from "./Splash";

const backend = new Backend(app.getAppPath(), app.isPackaged);
const gemini = new GeminiKey(backend.baseUrl);
const requestTimeoutMs = 180_000;
let mainWindow: BrowserWindow | null = null;
const iconPath = join(app.getAppPath(), "build", "icon.png");

function secureWebPreferences(preload?: string): Electron.WebPreferences {
  return {
    ...(preload ? { preload } : {}),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    webSecurity: true,
    spellcheck: false,
  };
}

function lockDown(window: BrowserWindow): void {
  const contents = window.webContents;
  contents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });
  contents.on("will-navigate", (event, url) => {
    if (url !== contents.getURL()) event.preventDefault();
  });
}

function createSplash(): BrowserWindow {
  const splash = new BrowserWindow({
    width: 520,
    height: 300,
    frame: false,
    resizable: false,
    show: false,
    icon: iconPath,
    backgroundColor: "#0a1113",
    webPreferences: secureWebPreferences(),
  });
  lockDown(splash);
  splash.once("ready-to-show", () => splash.show());
  void splash.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(splashHtml));
  return splash;
}

function setSplashStatus(splash: BrowserWindow, message: string): void {
  if (splash.isDestroyed()) return;
  const script = "document.getElementById('status').textContent = " + JSON.stringify(message) + ";";
  splash.webContents.executeJavaScript(script).catch(() => undefined);
}

function createMainWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1100,
    minHeight: 720,
    show: false,
    icon: iconPath,
    title: "Rasta AI | Delivery Control Tower",
    backgroundColor: "#0a1113",
    autoHideMenuBar: true,
    webPreferences: secureWebPreferences(join(__dirname, "../preload/Preload.js")),
  });
  lockDown(window);
  window.once("ready-to-show", () => window.show());
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (!app.isPackaged && devUrl) void window.loadURL(devUrl);
  else void window.loadFile(join(__dirname, "../renderer/index.html"));
  window.on("closed", () => { mainWindow = null; });
  return window;
}

function isBridgeRequest(value: unknown): value is BridgeRequest {
  if (typeof value !== "object" || value === null) return false;
  const { path, method } = value as Record<string, unknown>;
  if (typeof path !== "string" || !/^\/[A-Za-z0-9/_\-?=&.%]*$/.test(path)) return false;
  // The Gemini routes handle the key, so only GeminiKey in this process calls them.
  if (/gemini|%/i.test(new URL(backend.baseUrl + path).pathname)) return false;
  return method === "GET" || method === "POST";
}

function usesGemini(request: BridgeRequest): boolean {
  const body = request.body as { provider?: unknown } | null | undefined;
  return request.path === "/dispatch" && body?.provider === "gemini";
}

function readGeminiSetup(value: unknown): GeminiSetup {
  const { key, model } = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  return { ...(typeof key === "string" ? { key } : {}), ...(typeof model === "string" ? { model } : {}) };
}

async function forward(request: unknown): Promise<BridgeResponse> {
  if (!isBridgeRequest(request)) return { ok: false, status: 400, data: { detail: "Rejected malformed request." } };
  if (usesGemini(request)) {
    // The backend may have restarted since the key was set.
    const problem = await gemini.sync();
    if (problem) return { ok: false, status: 0, data: { detail: problem } };
  }
  const init: RequestInit = { method: request.method, signal: AbortSignal.timeout(requestTimeoutMs) };
  if (request.method === "POST") {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(request.body ?? {});
  }
  try {
    const response = await fetch(backend.baseUrl + request.path, init);
    const data: unknown = await response.json().catch(() => null);
    return { ok: response.ok, status: response.status, data };
  } catch (error) {
    const reason = error instanceof Error && error.name === "TimeoutError" ? "The backend took too long to answer." : "The backend is not reachable.";
    return { ok: false, status: 0, data: { detail: reason } };
  }
}

async function launch(): Promise<void> {
  const splash = createSplash();
  let info: BackendInfo;
  try {
    info = await backend.start((message) => setSplashStatus(splash, message));
  } catch (error) {
    const log = error instanceof BackendError ? error.log.slice(-15).join("\n") : "";
    const message = error instanceof Error ? error.message : String(error);
    const choice = await dialog.showMessageBox(splash, {
      type: "error",
      title: "Backend did not start",
      message,
      detail: (log || "No backend output.") + "\n\nStart it by hand with: python -m uvicorn api.Server:app --port " + backend.port,
      buttons: ["Retry", "Quit"],
      defaultId: 0,
      cancelId: 1,
    });
    splash.destroy();
    if (choice.response === 0) return launch();
    app.quit();
    return;
  }
  console.log("[main] backend " + info.origin + " at " + info.baseUrl);
  mainWindow = createMainWindow();
  mainWindow.once("ready-to-show", () => { if (!splash.isDestroyed()) splash.destroy(); });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  ipcMain.handle(channels.request, (_event, request: unknown) => forward(request));
  ipcMain.handle(channels.backendInfo, () => backend.details);
  ipcMain.handle(channels.geminiStatus, (_event, withModels: unknown) => gemini.status(withModels === true));
  ipcMain.handle(channels.geminiSetup, (_event, setup: unknown) => gemini.setup(readGeminiSetup(setup)));
  ipcMain.handle(channels.geminiRemove, () => gemini.remove());

  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    void gemini.load().then(launch);
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0 && backend.details) mainWindow = createMainWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
  let keyCleared = false;
  app.on("will-quit", (event) => {
    if (!keyCleared && gemini.hasKey && backend.details?.origin === "reused") {
      event.preventDefault(); // that backend outlives the app, so it must drop the key first
      keyCleared = true;
      void gemini.forget().finally(() => app.quit());
      return;
    }
    backend.stop();
  });
  process.on("exit", () => backend.stop());
  // A terminal Ctrl+C or a kill would otherwise end Electron without will-quit and orphan uvicorn.
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      backend.stop();
      app.quit();
    });
  }
}
