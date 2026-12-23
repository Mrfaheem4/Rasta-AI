import { useState } from "react";
import { api, errorMessage } from "../api/Client";
import type { Cell, HeuristicName, Instance, PlanRequest, PlanResult, SearchAlgorithm } from "../api/Types";
import { requestLabel } from "../map/SearchLab";
import { ClockIcon, CoinIcon, NodesIcon, RouteIcon } from "../Icons";
import { CardHead, Concept, MetaLine, Notice, Stat, number } from "../Ui";

const algorithms: [SearchAlgorithm, string][] = [
  ["astar", "A*"], ["ucs", "Uniform cost"], ["greedy", "Greedy best-first"], ["bfs", "Breadth-first"],
  ["dls", "Depth-limited"], ["ids", "Iterative deepening"],
];
const bounded = new Set<SearchAlgorithm>(["dls", "ids"]);

/** A second search run shown beside the first on the map. */
export interface CompareRun {
  plan: PlanResult;
  label: string;
}

interface TimingRow {
  algorithm: SearchAlgorithm;
  label: string;
  requestTitle: string;
  plan: PlanResult;
  found: boolean;
  cost: number | null;
  nodesExpanded: number;
  runtimeMs: number;
}

const concepts: Record<SearchAlgorithm, string> = {
  astar: "A* expands the state with the lowest cost so far plus estimated cost to finish.",
  ucs: "Uniform cost search expands the cheapest state so far. It is optimal but has no sense of direction.",
  greedy: "Greedy search follows the estimate alone. It expands few states, but the route may cost more.",
  bfs: "Breadth-first search finds the fewest steps. It ignores terrain cost.",
  dls: "Depth-limited search goes deep first and stops at the depth limit or the node cap.",
  ids: "Iterative deepening repeats depth-limited search with a growing limit. It uses little memory but repeats work.",
};

const heuristics: [HeuristicName, string][] = [
  ["tunnelMst", "Tunnel MST"], ["exactNearest", "Exact nearest"],
  ["manhattanNearest", "Manhattan nearest"], ["manhattanFarthest", "Manhattan farthest"],
];
const informed = new Set<SearchAlgorithm>(["astar", "greedy"]);

function formatMs(seconds: number): string {
  const ms = seconds * 1000;
  return ms >= 1000 ? (ms / 1000).toFixed(2) + " s" : number.format(ms) + " ms";
}

function stopVisitOrder(path: Cell[], stops: Cell[]): number[] {
  const order: number[] = [];
  const seen = new Set<number>();
  for (const [r, c] of path) {
    const idx = stops.findIndex(([sr, sc]) => sr === r && sc === c);
    if (idx >= 0 && !seen.has(idx)) {
      seen.add(idx);
      order.push(idx + 1);
    }
  }
  return order;
}

interface RoutePanelProps {
  instance: Instance;
  plan: PlanResult | null;
  onPlan: (plan: PlanResult | null, label?: string) => void;
  showExpanded: boolean;
  onShowExpanded: (show: boolean) => void;
  compare?: CompareRun | null;
  onCompare?: (run: CompareRun | null) => void;
}

export function RoutePanel({ instance, plan, onPlan, showExpanded, onShowExpanded, compare, onCompare }: RoutePanelProps) {
  const [algorithm, setAlgorithm] = useState<SearchAlgorithm>("astar");
  const [heuristic, setHeuristic] = useState<HeuristicName>("tunnelMst");
  const [limit, setLimit] = useState(60);
  const [maxNodes, setMaxNodes] = useState(25000);
  const [compareWith, setCompareWith] = useState<SearchAlgorithm | "">("");
  const [planning, setPlanning] = useState(false);
  const [benchmarking, setBenchmarking] = useState(false);
  const [timings, setTimings] = useState<TimingRow[]>([]);
  const [error, setError] = useState("");

  function recordTiming(alg: SearchAlgorithm, name: string, requestTitle: string, result: PlanResult) {
    const row: TimingRow = {
      algorithm: alg,
      label: name,
      requestTitle,
      plan: result,
      found: result.found,
      cost: result.cost,
      nodesExpanded: result.nodesExpanded,
      runtimeMs: result.runtime * 1000,
    };
    setTimings((prev) => [...prev.filter((r) => r.algorithm !== alg), row]
      .sort((a, b) => Number(b.found) - Number(a.found) || a.nodesExpanded - b.nodesExpanded));
  }

  const buildRequest = (name: SearchAlgorithm): PlanRequest => ({
    algorithm: name,
    ...(informed.has(name) ? { heuristic } : {}),
    ...(name === "dls" ? { limit } : {}),
    ...(bounded.has(name) ? { maxNodes } : {}),
  });

  async function planRoute() {
    setPlanning(true);
    setError("");
    try {
      const first = buildRequest(algorithm);
      const firstResult = await api.plan(first);
      const firstTitle = requestLabel(first);
      onPlan(firstResult, firstTitle);
      recordTiming(algorithm, algorithms.find(([v]) => v === algorithm)?.[1] ?? algorithm, firstTitle, firstResult);

      if (compareWith) {
        const second = buildRequest(compareWith);
        const secondResult = await api.plan(second);
        const secondTitle = requestLabel(second);
        onCompare?.({ plan: secondResult, label: secondTitle });
        recordTiming(compareWith, algorithms.find(([v]) => v === compareWith)?.[1] ?? compareWith, secondTitle, secondResult);
        onShowExpanded(true);
      } else {
        onCompare?.(null);
      }
    } catch (problem) {
      setError("Could not calculate the route. " + errorMessage(problem));
    } finally {
      setPlanning(false);
    }
  }

  async function timeAllAlgorithms() {
    setBenchmarking(true);
    setError("");
    try {
      for (const [alg, name] of algorithms) {
        const req = buildRequest(alg);
        const res = await api.plan(req);
        const title = requestLabel(req);
        recordTiming(alg, name, title, res);
        if (alg === algorithm) onPlan(res, title);
      }
    } catch (problem) {
      setError("Benchmark interrupted. " + errorMessage(problem));
    } finally {
      setBenchmarking(false);
    }
  }

  const terrainAt = (row: number, col: number) => ["road", "grass", "mud", "ford"][instance.grid[row]?.[col] ?? -1] ?? "obstacle";
  const label = algorithms.find(([value]) => value === algorithm)?.[1] ?? algorithm;
  const maxMs = timings.reduce((m, r) => Math.max(m, r.runtimeMs), 1);
  const bestCost = timings.filter((r) => r.found && r.cost !== null).reduce((m, r) => Math.min(m, r.cost ?? Infinity), Infinity);
  const order = plan?.found ? stopVisitOrder(plan.path, instance.stops) : [];
  const busy = planning || benchmarking;

  return <>
    <CardHead icon={<RouteIcon size={20} />} title="Route planner">
      <MetaLine live={Boolean(plan?.found)} items={[plan?.found ? "Route ready" : "No route yet", instance.rows + " × " + instance.cols + " grid", "Instance " + instance.instanceId]} />
    </CardHead>
    <Concept>
      {concepts[algorithm]}
      {algorithm === "astar" && (heuristic.startsWith("manhattan")
        ? " Manhattan distance ignores the tunnels, so it can overestimate and the route is not guaranteed to be optimal."
        : " This heuristic never overestimates, so the route is optimal.")}
    </Concept>

    <dl className="statRow">
      <Stat label="Cost" icon={<CoinIcon size={13} />}>{plan?.found ? number.format(plan.cost ?? 0) : "—"}</Stat>
      <Stat label="Expanded" icon={<NodesIcon size={13} />}>{plan ? plan.nodesExpanded.toLocaleString() : "—"}</Stat>
      <Stat label="Time" icon={<ClockIcon size={13} />}>{plan ? formatMs(plan.runtime) : "—"}</Stat>
    </dl>

    {order.length > 0 && (
      <div className="section">
        <div className="sectionTitle"><h3>Delivery order</h3><span>{plan?.actions.length ?? 0} steps</span></div>
        <ol className="stopOrder" aria-label="Delivery stop order">
          <li><span className="stopChip depot">D</span></li>
          {order.map((n) => <li key={n}><span className="stopArrow" aria-hidden="true">→</span><span className="stopChip">{n}</span></li>)}
        </ol>
      </div>
    )}

    <div className="section">
      <div className="fieldRow">
        <label className="field"><span>Algorithm</span>
          <select className="select" value={algorithm} disabled={busy} onChange={(event) => setAlgorithm(event.target.value as SearchAlgorithm)}>
            {algorithms.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select>
        </label>
        <label className="field"><span>Heuristic</span>
          <select className="select" value={heuristic} disabled={busy || !informed.has(algorithm)}
            onChange={(event) => setHeuristic(event.target.value as HeuristicName)}>
            {heuristics.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select>
        </label>
      </div>
      {bounded.has(algorithm) && (
        <div className="fieldRow">
          {algorithm === "dls" && <label className="field"><span>Depth limit</span>
            <input className="select" type="number" min={1} max={400} value={limit} disabled={busy}
              onChange={(event) => setLimit(Math.max(1, Number(event.target.value) || 1))} />
          </label>}
          <label className="field"><span>Node cap</span>
            <input className="select" type="number" min={1000} step={1000} value={maxNodes} disabled={busy}
              onChange={(event) => setMaxNodes(Math.max(1000, Number(event.target.value) || 1000))} />
          </label>
        </div>
      )}
      <label className="field"><span>Compare with</span>
        <select className="select" value={compareWith} disabled={busy} onChange={(event) => setCompareWith(event.target.value as SearchAlgorithm | "")}>
          <option value="">No comparison</option>
          {algorithms.filter(([value]) => value !== algorithm).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </select>
      </label>
      <label className="check">
        <input type="checkbox" checked={showExpanded} onChange={(event) => onShowExpanded(event.target.checked)} />
        Animate the search on the map
      </label>
      {compare && showExpanded && (
        <p className="body">
          Side by side: <strong>{compare.label}</strong> · {formatMs(compare.plan.runtime)} · cost {compare.plan.found ? number.format(compare.plan.cost ?? 0) : "not found"} · {compare.plan.nodesExpanded.toLocaleString()} expanded
        </p>
      )}
    </div>

    <div className="buttonRow">
      <button type="button" className="button primary" disabled={busy} onClick={() => void planRoute()}>
        {planning ? "Planning…" : "Plan " + label + " route"}
      </button>
      <button type="button" className="button" disabled={busy} onClick={() => void timeAllAlgorithms()}>
        {benchmarking ? "Comparing…" : "Compare all six"}
      </button>
    </div>
    {plan && !plan.found && <Notice tone="warn">No route could reach all stops.</Notice>}
    {error && <Notice tone="error">{error}</Notice>}

    {timings.length > 0 && <>
      <hr className="divider" />
      <div className="section">
        <div className="sectionTitle"><h3>Algorithm comparison</h3><span>fewest nodes first · click a row</span></div>
        <table className="dataTable" aria-label="Algorithm runtimes">
          <thead><tr><th scope="col">#</th><th scope="col">Algorithm</th><th scope="col">Cost</th><th scope="col">Nodes</th><th scope="col">Time</th></tr></thead>
          <tbody>{timings.map((row, idx) => (
            <tr key={row.algorithm} data-selected={row.algorithm === algorithm}
              style={{ cursor: "pointer" }}
              onClick={() => { setAlgorithm(row.algorithm); onPlan(row.plan, row.requestTitle); }}>
              <td className="mono">{idx + 1}</td>
              <th scope="row">
                {row.label}
                {row.found && row.cost === bestCost && <span className="optTag">Optimal</span>}
              </th>
              <td className={row.found ? "mono" : undefined}>{row.found ? number.format(row.cost ?? 0) : "not found"}</td>
              <td className="mono">{row.nodesExpanded.toLocaleString()}</td>
              <td>
                <div className="timeBarWrap">
                  <span className="mono">{formatMs(row.runtimeMs / 1000)}</span>
                  <div className="timeBarTrack">
                    <div className="timeBarFill" style={{ width: Math.max(4, Math.round((row.runtimeMs / maxMs) * 100)) + "%" }} />
                  </div>
                </div>
              </td>
            </tr>
          ))}</tbody>
        </table>
        <p className="hint">Compare nodes first: times include memory tracing, which slows every search.</p>
      </div>
    </>}

    <hr className="divider" />
    <div className="section">
      <div className="sectionTitle"><h3>Delivery stops</h3><span>{instance.stops.length} stops · depot ({instance.start.join(", ")})</span></div>
      <table className="dataTable">
        <thead><tr><th scope="col">Stop</th><th scope="col">Cell</th><th scope="col">Terrain</th><th scope="col">Entry cost</th></tr></thead>
        <tbody>{instance.stops.map(([row, col], index) => {
          const name = terrainAt(row, col);
          return (
            <tr key={row + "," + col}>
              <th scope="row">Stop {index + 1}</th>
              <td className="mono">{row}, {col}</td>
              <td>{name}</td>
              <td>{instance.terrainCost[name as keyof Instance["terrainCost"]] ?? "—"}</td>
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  </>;
}
