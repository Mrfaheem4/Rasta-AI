import { useState } from "react";
import { api, errorMessage } from "../api/Client";
import type { HeuristicName, Instance, PlanResult, SearchAlgorithm } from "../api/Types";
import { ClockIcon, CoinIcon, NodesIcon, RouteIcon } from "../Icons";
import { CardHead, MetaLine, Notice, Stat, number } from "../Ui";

const algorithms: [SearchAlgorithm, string][] = [
  ["astar", "A*"], ["ucs", "Uniform cost"], ["greedy", "Greedy best-first"], ["bfs", "Breadth-first"],
];
const heuristics: [HeuristicName, string][] = [
  ["tunnelMst", "Tunnel MST"], ["exactNearest", "Exact nearest"],
  ["manhattanNearest", "Manhattan nearest"], ["manhattanFarthest", "Manhattan farthest"],
];
const informed = new Set<SearchAlgorithm>(["astar", "greedy"]);

interface RoutePanelProps {
  instance: Instance;
  plan: PlanResult | null;
  onPlan: (plan: PlanResult | null) => void;
  showExpanded: boolean;
  onShowExpanded: (show: boolean) => void;
}

export function RoutePanel({ instance, plan, onPlan, showExpanded, onShowExpanded }: RoutePanelProps) {
  const [algorithm, setAlgorithm] = useState<SearchAlgorithm>("astar");
  const [heuristic, setHeuristic] = useState<HeuristicName>("tunnelMst");
  const [planning, setPlanning] = useState(false);
  const [error, setError] = useState("");

  async function planRoute() {
    setPlanning(true);
    setError("");
    try {
      onPlan(await api.plan({ algorithm, heuristic }));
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
      <label className="check">
        <input type="checkbox" checked={showExpanded} onChange={(event) => onShowExpanded(event.target.checked)} />
        Show expanded cells on the map
      </label>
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
