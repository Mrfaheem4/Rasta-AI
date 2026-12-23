// Contract between the preload script and the renderer. Imported by both sides as types only.

export type HttpMethod = "GET" | "POST";

export interface BridgeRequest {
  path: string;
  method: HttpMethod;
  body?: unknown;
}

export interface BridgeResponse {
  ok: boolean;
  status: number;
  data: unknown;
}

export interface BackendInfo {
  baseUrl: string;
  /** "spawned" when the app started uvicorn itself, "reused" when one was already listening. */
  origin: "spawned" | "reused";
  python: string | null;
}

export interface GeminiModel {
  id: string;
  label: string;
}

/** Leave key out to keep the saved one, and model out for the default. */
export interface GeminiSetup {
  key?: string;
  model?: string;
}

/** What the renderer may know about the Gemini provider. It never contains the key. */
export interface GeminiResult {
  ok: boolean;
  reason: string | null;
  models: GeminiModel[];
  keySaved: boolean;
  /** "session" when this machine cannot encrypt the key, so it is lost when the app closes. */
  storage: "encrypted" | "session" | null;
  model: string | null;
  notice: string | null;
}

export interface RastaBridge {
  request(request: BridgeRequest): Promise<BridgeResponse>;
  backendInfo(): Promise<BackendInfo>;
  geminiStatus(withModels: boolean): Promise<GeminiResult>;
  geminiSetup(setup: GeminiSetup): Promise<GeminiResult>;
  geminiRemove(): Promise<GeminiResult>;
}

export const channels = {
  request: "rasta:request",
  backendInfo: "rasta:backendInfo",
  geminiStatus: "rasta:geminiStatus",
  geminiSetup: "rasta:geminiSetup",
  geminiRemove: "rasta:geminiRemove",
} as const;
