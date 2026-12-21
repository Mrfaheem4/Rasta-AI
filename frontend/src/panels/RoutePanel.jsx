import React, { useState } from "react";

const algorithms = [["astar", "A*"], ["ucs", "UCS"], ["greedy", "Greedy"], ["bfs", "BFS"], ["ids", "IDS"], ["dls", "DLS"]];
const heuristics = [["tunnelMst", "Tunnel MST"], ["exactNearest", "Exact nearest"], ["manhattanNearest", "Manhattan nearest"], ["manhattanFarthest", "Manhattan farthest"]];
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

export function stopOrder(path, stops) {
  const order = [], seen = new Set();
  for (const cell of path) {
    const index = stops.findIndex(([r, c]) => r === cell[0] && c === cell[1]);
    if (index >= 0 && !seen.has(index)) { seen.add(index); order.push(index + 1); }
  }
  return order;
}

export function RoutePanel({ instance, plan, onPlan, request }) {
  const [algorithm, setAlgorithm] = useState("astar");
  const [heuristic, setHeuristic] = useState("tunnelMst");
  const [weight, setWeight] = useState(1);
  const [limit, setLimit] = useState(200);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const informed = algorithm === "astar" || algorithm === "greedy";
  const slow = algorithm === "bfs" || algorithm === "ids" || algorithm === "dls";
  const label = algorithms.find(([key]) => key === algorithm)[1];

  async function run() {
    setBusy(true); setError("");
    const body = { algorithm };
    if (informed) body.heuristic = heuristic;
    if (algorithm === "astar") body.weight = weight;
    if (algorithm === "dls") body.limit = limit;
    if (algorithm === "ids" || algorithm === "dls") body.maxNodes = 250000;
    try {
      onPlan({ ...(await request("/plan", body)), algorithm, label });
    } catch (problem) {
      setError("Could not calculate the route. " + problem.message);
    } finally { setBusy(false); }
  }

  const order = plan?.found ? stopOrder(plan.path, instance.stops) : [];
  return (
    <section className="panel riskPanel">
      <h3>Route planner</h3>
      <p className="muted">Pick a search algorithm and plan the tour from the depot through all six stops.</p>
      <div className="routeChoices" role="group" aria-label="Algorithm">
        {algorithms.map(([key, name]) => (
          <button key={key} type="button" aria-pressed={algorithm === key} disabled={busy} onClick={() => setAlgorithm(key)}>{name}</button>
        ))}
      </div>
      {informed && <label className="riskField">Heuristic
        <select value={heuristic} disabled={busy} onChange={(event) => setHeuristic(event.target.value)}>
          {heuristics.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
      </label>}
      {algorithm === "astar" && <label className="riskField">
        <span>Heuristic weight <strong>{weight.toFixed(1)}</strong></span>
        <input type="range" min="1" max="3" step="0.1" value={weight} disabled={busy} onChange={(event) => setWeight(Number(event.target.value))} />
      </label>}
      {algorithm === "dls" && <label className="riskField">Depth limit
        <input type="number" min="1" max="1000" value={limit} disabled={busy} onChange={(event) => setLimit(Number(event.target.value) || 1)} />
      </label>}
      {slow && <p className="hint">Uninformed search expands many nodes and may find no route within its limit.</p>}
      <button type="button" className="primary planButton" disabled={busy} onClick={run}>
        {busy ? "Planning…" : "Plan " + label + " route"}
      </button>
      {error && <p role="alert">{error}</p>}
      {plan && !plan.found && <p role="status">No route could reach all stops{plan.nodesExpanded ? " after " + plan.nodesExpanded + " nodes" : ""}.</p>}
      {plan?.found && <>
        <h4 className="replayHeading">Delivery order</h4>
        <ol className="stopOrder" aria-label="Stop order">
          <li><span className="stopChip depot">D</span></li>
          {order.map((n) => <li key={n}><span className="stopArrow" aria-hidden="true">→</span><span className="stopChip">{n}</span></li>)}
        </ol>
        <dl className="replayStats">
          <div><dt>Cost</dt><dd>{number.format(plan.baseCost ?? plan.cost)}</dd></div>
          <div><dt>Nodes</dt><dd>{number.format(plan.nodesExpanded)}</dd></div>
          <div><dt>Steps</dt><dd>{plan.actions?.length ?? "—"}</dd></div>
        </dl>
      </>}
    </section>
  );
}
