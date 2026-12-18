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

export interface RastaBridge {
  request(request: BridgeRequest): Promise<BridgeResponse>;
  backendInfo(): Promise<BackendInfo>;
}

export const channels = {
  request: "rasta:request",
  backendInfo: "rasta:backendInfo",
} as const;
