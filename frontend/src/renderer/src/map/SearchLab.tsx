import { useEffect, useRef, useState } from "react";
import { CityMap } from "./CityMap";
import type { CityMapProps, SearchTrace } from "./Types";

export type SearchAlgorithm = "bfs" | "ucs" | "dls" | "ids" | "greedy" | "astar";
export type HeuristicName = "tunnelMst" | "exactNearest" | "manhattanNearest" | "manhattanFarthest";

export interface SearchRequest {
  algorithm: SearchAlgorithm;
  heuristic?: HeuristicName;
  limit?: number;
  maxNodes?: number;
}

/** The fields of a POST /plan response that the animation uses. */
export interface PlanLike {
  found: boolean;
  cost: number | null;
  path: [number, number][];
  nodesExpanded: number;
  expanded: [number, number, number][];
  runtime?: number;
}

export const algorithmOptions: { id: SearchAlgorithm; label: string; informed?: boolean }[] = [
  { id: "bfs", label: "BFS" },
  { id: "ucs", label: "UCS" },
  { id: "dls", label: "DLS" },
  { id: "ids", label: "IDS" },
  { id: "greedy", label: "Greedy", informed: true },
  { id: "astar", label: "A*", informed: true },
];

export const heuristicOptions: { id: HeuristicName; label: string }[] = [
  { id: "tunnelMst", label: "Tunnel MST" },
  { id: "exactNearest", label: "Exact nearest" },
  { id: "manhattanNearest", label: "Manhattan nearest" },
  { id: "manhattanFarthest", label: "Manhattan farthest" },
];

export function requestLabel(request: SearchRequest): string {
  const option = algorithmOptions.find((item) => item.id === request.algorithm);
  const name = option?.label ?? request.algorithm;
  if (option?.informed) return name + " · " + (heuristicOptions.find((item) => item.id === request.heuristic)?.label ?? request.heuristic ?? "");
  if (request.algorithm === "dls") return name + " · limit " + (request.limit ?? "");
  return name;
}

/** Normalises a request: drops fields the algorithm ignores, fills the bounded searches' caps. */
export function normaliseRequest(request: SearchRequest): SearchRequest {
  const informed = request.algorithm === "astar" || request.algorithm === "greedy";
  return {
    algorithm: request.algorithm,
    ...(informed ? { heuristic: request.heuristic ?? "tunnelMst" } : {}),
    ...(request.algorithm === "dls" ? { limit: request.limit ?? 60 } : {}),
    ...(request.algorithm === "dls" || request.algorithm === "ids" ? { maxNodes: request.maxNodes ?? 25000 } : {}),
  };
}

export function traceFromPlan(plan: PlanLike, label: string): SearchTrace {
  return {
    label, found: plan.found, cost: plan.cost, path: plan.path, nodesExpanded: plan.nodesExpanded, expanded: plan.expanded,
    ...(plan.runtime === undefined ? {} : { runtime: plan.runtime }),
  };
}

function Picker({ value, onChange, disabled, accent }: { value: SearchRequest; onChange: (next: SearchRequest) => void; disabled: boolean; accent: string }) {
  const informed = value.algorithm === "astar" || value.algorithm === "greedy";
  return (
    <div className="labRow">
      <span className="slot" style={{ background: accent, boxShadow: "0 0 8px " + accent }} aria-hidden />
      <select aria-label="Algorithm" value={value.algorithm} disabled={disabled}
        onChange={(event) => onChange({ ...value, algorithm: event.target.value as SearchAlgorithm })}>
        {algorithmOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
      </select>
      {informed && (
        <select aria-label="Heuristic" value={value.heuristic ?? "tunnelMst"} disabled={disabled}
          onChange={(event) => onChange({ ...value, heuristic: event.target.value as HeuristicName })}>
          {heuristicOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
        </select>
      )}
      {value.algorithm === "dls" && (
        <label className="labStatus">limit <input type="number" min={1} max={400} value={value.limit ?? 60} disabled={disabled}
          onChange={(event) => onChange({ ...value, limit: Number(event.target.value) })} /></label>
      )}
      {(value.algorithm === "dls" || value.algorithm === "ids") && (
        <label className="labStatus">max nodes <input type="number" min={1000} step={1000} value={value.maxNodes ?? 25000} disabled={disabled}
          onChange={(event) => onChange({ ...value, maxNodes: Number(event.target.value) })} /></label>
      )}
    </div>
  );
}

/**
 * Algorithm picker plus the animated map. `plan` calls POST /plan (the host owns the API client).
 * With compare on, both searches run and play side by side on one clock.
 */
export function SearchLab({ plan, autoRun = true, ...mapProps }: Omit<CityMapProps, "search" | "compare"> & {
  plan: (request: SearchRequest) => Promise<PlanLike>;
  autoRun?: boolean;
}) {
  const [first, setFirst] = useState<SearchRequest>({ algorithm: "astar", heuristic: "tunnelMst" });
  const [second, setSecond] = useState<SearchRequest>({ algorithm: "ucs" });
  const [comparing, setComparing] = useState(false);
  const [traces, setTraces] = useState<SearchTrace[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ran = useRef(false);

  async function run() {
    setBusy(true);
    setError("");
    try {
      const requests = (comparing ? [first, second] : [first]).map(normaliseRequest);
      const plans = await Promise.all(requests.map((request) => plan(request)));
      setTraces(plans.map((result, index) => traceFromPlan(result, requestLabel(requests[index]!))));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!autoRun || ran.current) return;
    ran.current = true;
    void run();
    // first mount only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRun]);

  const slow = [first, ...(comparing ? [second] : [])].some((request) => request.algorithm === "ucs" || request.algorithm === "bfs");
  const hud = (
    <>
      <div className="searchLab glass">
        <h3>Search</h3>
        <Picker value={first} onChange={setFirst} disabled={busy} accent="#5ad1c4" />
        {comparing && <Picker value={second} onChange={setSecond} disabled={busy} accent="#f2c58f" />}
        <div className="labActions">
          <button type="button" className="runButton" disabled={busy} onClick={() => void run()}>{comparing ? "Run both" : "Run search"}</button>
          <button type="button" aria-pressed={comparing} disabled={busy} onClick={() => setComparing((value) => !value)}>Compare</button>
        </div>
        {busy && <div className="labStatus" role="status"><span className="spinner" />Searching{slow ? " (uninformed search takes a few seconds)" : ""}…</div>}
        {error && <div className="labStatus error" role="alert">{error}</div>}
      </div>
      {mapProps.hud}
    </>
  );
  return <CityMap {...mapProps} hud={hud} search={traces[0]} compare={traces[1]} />;
}
