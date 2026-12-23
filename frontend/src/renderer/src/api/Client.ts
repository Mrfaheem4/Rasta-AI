// Typed client for the backend. Every call goes through the preload bridge; the main process does the HTTP.
import type { HttpMethod } from "../../../shared/Bridge";
import type {
  ConfirmRequest,
  DayMode,
  DayResult,
  DispatchEnvelope,
  DispatchOptions,
  DispatchRequest,
  Health,
  Instance,
  ModeRequest,
  ParamsRequest,
  PlanRequest,
  PlanResult,
  Region,
  RescheduleProposal,
  RiskEvidence,
  RiskGrid,
  RiskQuery,
  RiskRoutes,
  RouteToolResult,
  ScheduleResult,
  SimRequest,
  SimRun,
  SimStart,
  SimStep,
} from "./Types";

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ApiError";
  }
}

function abortError(): DOMException {
  return new DOMException("The request was cancelled.", "AbortError");
}

export function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function call<T>(method: HttpMethod, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) throw abortError();
  const pending = window.rasta.request({ path, method, body });
  const response = await (signal
    ? Promise.race([
        pending,
        new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(abortError()), { once: true })),
      ])
    : pending);
  if (!response.ok) {
    const detail = (response.data as { detail?: unknown } | null)?.detail;
    const message = typeof detail === "string" ? detail
      : response.status === 0 ? "The backend is not reachable."
      : "The API returned HTTP " + response.status + ".";
    throw new ApiError(message, response.status);
  }
  return response.data as T;
}

function query(values: Record<string, string | number | boolean | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) params.set(key, String(value));
  }
  const text = params.toString();
  return text ? "?" + text : "";
}

export const api = {
  health: (signal?: AbortSignal) => call<Health>("GET", "/health", undefined, signal),
  instance: (signal?: AbortSignal) => call<Instance>("GET", "/instance", undefined, signal),
  setParams: (body: ParamsRequest) => call<Instance>("POST", "/params", body),
  resetParams: () => call<Instance>("POST", "/params/reset"),
  setMode: (body: ModeRequest) => call<Instance>("POST", "/mode", body),
  plan: (body: PlanRequest, signal?: AbortSignal) => call<PlanResult>("POST", "/plan", body, signal),

  simStart: (body: SimRequest, signal?: AbortSignal) => call<SimStart>("POST", "/sim/start", body, signal),
  simStep: (simId: number, steps = 1, signal?: AbortSignal) => call<SimStep>("POST", "/sim/step", { simId, steps }, signal),
  simRun: (body: SimRequest, signal?: AbortSignal) => call<SimRun>("POST", "/sim/run", body, signal),

  risk: (slot: number, evidence: RiskEvidence = {}, signal?: AbortSignal) =>
    call<RiskGrid>("GET", "/risk" + query({ slot, ...evidence }), undefined, signal),
  riskQuery: (region: Region, slot: number, evidence: RiskEvidence = {}, signal?: AbortSignal) =>
    call<RiskQuery>("GET", "/risk/query" + query({ region, slot, ...evidence }), undefined, signal),
  riskRoutes: (slot: number, stop?: number, evidence: RiskEvidence = {}, signal?: AbortSignal) =>
    call<RiskRoutes>("GET", "/risk/routes" + query({ slot, stop, ...evidence }), undefined, signal),

  schedule: (signal?: AbortSignal) => call<ScheduleResult>("GET", "/schedule", undefined, signal),
  day: (mode: DayMode, seed: number, disrupted: boolean, signal?: AbortSignal) =>
    call<DayResult>("GET", "/day" + query({ mode, seed, disrupted }), undefined, signal),

  dispatchOptions: (signal?: AbortSignal) => call<DispatchOptions>("GET", "/dispatch/options", undefined, signal),
  dispatch: (body: DispatchRequest) => call<DispatchEnvelope>("POST", "/dispatch", body),
  confirm: (body: ConfirmRequest) => call<DispatchEnvelope>("POST", "/dispatch/confirm", body),
};

// Narrowing helpers for the dispatcher's untyped tool results.
export function isRouteResult(value: unknown): value is RouteToolResult & { path: [number, number][] } {
  return typeof value === "object" && value !== null && Array.isArray((value as RouteToolResult).path);
}

export function isRescheduleProposal(value: unknown): value is RescheduleProposal {
  return typeof value === "object" && value !== null && (value as RescheduleProposal).status === "proposed"
    && Array.isArray((value as RescheduleProposal).assignments);
}
