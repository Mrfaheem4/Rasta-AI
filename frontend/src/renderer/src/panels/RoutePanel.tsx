import { useState } from "react";
import { api, errorMessage } from "../api/Client";
import type { HeuristicName, Instance, PlanRequest, PlanResult, SearchAlgorithm } from "../api/Types";
import { requestLabel } from "../map/SearchLab";
import { ClockIcon, CoinIcon, NodesIcon, RouteIcon } from "../Icons";
import { CardHead, MetaLine, Notice, Stat, number } from "../Ui";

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
const heuristics: [HeuristicName, string][] = [
  ["tunnelMst", "Tunnel MST"], ["exactNearest", "Exact nearest"],
  ["manhattanNearest", "Manhattan nearest"], ["manhattanFarthest", "Manhattan farthest"],
];
const informed = new Set<SearchAlgorithm>(["astar", "greedy"]);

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
  const [error, setError] = useState("");

  async function planRoute() {
    setPlanning(true);
    setError("");
    try {
      // DLS and IDS are capped so a deep search cannot stall the backend
      const request = (name: SearchAlgorithm): PlanRequest => ({
        algorithm: name,
        ...(informed.has(name) ? { heuristic } : {}),
        ...(name === "dls" ? { limit } : {}),
        ...(bounded.has(name) ? { maxNodes } : {}),
      });
      const first = request(algorithm);
      onPlan(await api.plan(first), requestLabel(first));
      if (compareWith) {
        const second = request(compareWith);
        onCompare?.({ plan: await api.plan(second), label: requestLabel(second) });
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

  const terrainAt = (row: number, col: number) => ["road", "grass", "mud", "ford"][instance.grid[row]?.[col] ?? -1] ?? "obstacle";
  const label = algorithms.find(([value]) => value === algorithm)?.[1] ?? algorithm;

  return <>
    <CardHead icon={<RouteIcon size={22} />} title="Route planner">
      <MetaLine live items={[plan?.found ? "Route ready" : "No route yet", instance.rows + " × " + instance.cols + " grid", "Instance " + instance.instanceId]} />
    </CardHead>

    <dl className="statRow">
      <Stat label="Cost" icon={<CoinIcon size={13} />}>{plan?.found ? number.format(plan.cost ?? 0) : "—"}</Stat>
      <Stat label="Expanded" icon={<NodesIcon size={13} />}>{plan ? plan.nodesExpanded.toLocaleString() : "—"}</Stat>
      <Stat label="Runtime" icon={<ClockIcon size={13} />}>{plan ? number.format(plan.runtime * 1000) + " ms" : "—"}</Stat>
    </dl>

    <div className="section">
      <div className="fieldRow">
        <label className="field"><span>Algorithm</span>
          <select className="select" value={algorithm} disabled={planning} onChange={(event) => setAlgorithm(event.target.value as SearchAlgorithm)}>
            {algorithms.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select>
        </label>
        <label className="field"><span>Heuristic</span>
          <select className="select" value={heuristic} disabled={planning || !informed.has(algorithm)}
            onChange={(event) => setHeuristic(event.target.value as HeuristicName)}>
            {heuristics.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select>
        </label>
      </div>
      {bounded.has(algorithm) && (
        <div className="fieldRow">
          {algorithm === "dls" && <label className="field"><span>Depth limit</span>
            <input className="select" type="number" min={1} max={400} value={limit} disabled={planning}
              onChange={(event) => setLimit(Math.max(1, Number(event.target.value) || 1))} />
          </label>}
          <label className="field"><span>Node cap</span>
            <input className="select" type="number" min={1000} step={1000} value={maxNodes} disabled={planning}
              onChange={(event) => setMaxNodes(Math.max(1000, Number(event.target.value) || 1000))} />
          </label>
        </div>
      )}
      <label className="field"><span>Compare with</span>
        <select className="select" value={compareWith} disabled={planning} onChange={(event) => setCompareWith(event.target.value as SearchAlgorithm | "")}>
          <option value="">No comparison</option>
          {algorithms.filter(([value]) => value !== algorithm).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </select>
      </label>
      <label className="check">
        <input type="checkbox" checked={showExpanded} onChange={(event) => onShowExpanded(event.target.checked)} />
        Animate the search on the map
      </label>
      {compare && showExpanded && <p className="muted">Side by side: {compare.label} · cost {compare.plan.found ? number.format(compare.plan.cost ?? 0) : "not found"} · {compare.plan.nodesExpanded.toLocaleString()} expanded</p>}
    </div>

    <button type="button" className="button primary" disabled={planning} onClick={() => void planRoute()}>
      {planning ? "Planning…" : "Plan " + label + " route"}
    </button>
    {plan && !plan.found && <Notice tone="warn">No route could reach all stops.</Notice>}
    {error && <Notice tone="error">{error}</Notice>}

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
