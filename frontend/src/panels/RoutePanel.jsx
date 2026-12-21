import React, { useState } from "react";
import { Flag, Trophy } from "lucide-react";

const algorithms = [["astar", "A*"], ["ucs", "UCS"], ["greedy", "Greedy"], ["bfs", "BFS"], ["ids", "IDS"], ["dls", "DLS"]];
const racePool = [["astar", "A*"], ["greedy", "Greedy"], ["ucs", "UCS"], ["bfs", "BFS"]];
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

export function RoutePanel({ instance, plan, onPlan, onRaceRoutes, request }) {
  const [tab, setTab] = useState("single");
  const [algorithm, setAlgorithm] = useState("astar");
  const [heuristic, setHeuristic] = useState("tunnelMst");
  const [weight, setWeight] = useState(1);
  const [limit, setLimit] = useState(200);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Race state
  const [racers, setRacers] = useState(["astar", "greedy", "ucs"]);
  const [results, setResults] = useState([]);
  const [showAll, setShowAll] = useState(true);

  const informed = algorithm === "astar" || algorithm === "greedy";
  const slow = algorithm === "bfs" || algorithm === "ids" || algorithm === "dls";
  const label = algorithms.find(([key]) => key === algorithm)[1];

  async function runSingle() {
    setBusy(true); setError("");
    const body = { algorithm };
    if (informed) body.heuristic = heuristic;
    if (algorithm === "astar") body.weight = weight;
    if (algorithm === "dls") body.limit = limit;
    if (algorithm === "ids" || algorithm === "dls") body.maxNodes = 250000;
    try {
      onRaceRoutes?.(null);
      onPlan({ ...(await request("/plan", body)), algorithm, label });
    } catch (problem) {
      setError("Could not calculate the route. " + problem.message);
    } finally { setBusy(false); }
  }

  function toggleRacer(key) {
    setRacers((prev) => prev.includes(key) ? (prev.length > 2 ? prev.filter((k) => k !== key) : prev) : [...prev, key]);
  }

  async function runRace() {
    setBusy(true); setError(""); setResults([]);
    const collected = [];
    try {
      for (const key of racers) {
        const name = algorithms.find(([k]) => k === key)[1];
        const body = { algorithm: key };
        if (key === "astar" || key === "greedy") body.heuristic = heuristic;
        const res = await request("/plan", body);
        collected.push({ ...res, algorithm: key, label: name });
        setResults([...collected]);
      }
      const ranked = [...collected].sort((a, b) => {
        if (a.found !== b.found) return a.found ? -1 : 1;
        if (a.cost !== b.cost) return (a.cost ?? Infinity) - (b.cost ?? Infinity);
        return (a.nodesExpanded ?? Infinity) - (b.nodesExpanded ?? Infinity);
      });
      setResults(ranked);
      const winner = ranked.find((r) => r.found);
      if (winner) onPlan(winner);
      const paths = ranked.filter((r) => r.found && r.path).map((r) => r.path);
      onRaceRoutes?.(showAll ? paths : null);
    } catch (problem) {
      setError("Race interrupted. " + problem.message);
    } finally { setBusy(false); }
  }

  const bestCost = results.filter((r) => r.found).reduce((min, r) => Math.min(min, r.cost ?? Infinity), Infinity);
  const order = plan?.found ? stopOrder(plan.path, instance.stops) : [];

  return (
    <section className="panel riskPanel">
      <div className="panelHead">
        <h3>Route planner</h3>
        <div className="routeChoices" role="group" aria-label="Planner mode">
          <button type="button" aria-pressed={tab === "single"} onClick={() => { setTab("single"); onRaceRoutes?.(null); }}>Single</button>
          <button type="button" aria-pressed={tab === "race"} onClick={() => setTab("race")}>
            <Flag size={12} style={{ marginRight: 4, verticalAlign: -1 }} />Race
          </button>
        </div>
      </div>

      {tab === "single" ? (
        <>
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
          <button type="button" className="primary planButton" disabled={busy} onClick={runSingle}>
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
              <div><dt>Time</dt><dd>{plan.runtime ? Math.round(plan.runtime * 1000) + "ms" : (plan.actions?.length ?? "—")}</dd></div>
            </dl>
          </>}
        </>
      ) : (
        <>
          <p className="muted">Select 2–4 algorithms to race head-to-head on the same instance.</p>
          <div className="routeChoices" role="group" aria-label="Race competitors">
            {racePool.map(([key, name]) => (
              <button key={key} type="button" aria-pressed={racers.includes(key)} disabled={busy} onClick={() => toggleRacer(key)}>
                {name}
              </button>
            ))}
          </div>
          <label className="riskCheckbox">
            <input type="checkbox" checked={showAll} onChange={(e) => {
              setShowAll(e.target.checked);
              onRaceRoutes?.(e.target.checked ? results.filter((r) => r.found && r.path).map((r) => r.path) : null);
            }} />
            Overlay all routes on map
          </label>
          <button type="button" className="primary" disabled={busy} onClick={runRace}>
            {busy ? "Racing…" : "Run algorithm race"}
          </button>
          {error && <p role="alert">{error}</p>}
          {results.length > 0 && (
            <table className="routeCosts raceTable" aria-label="Algorithm race podium">
              <thead>
                <tr><th scope="col">Rank</th><th scope="col">Algo</th><th scope="col">Cost</th><th scope="col">Nodes</th></tr>
              </thead>
              <tbody>
                {results.map((r, i) => (
                  <tr key={r.algorithm} data-selected={plan?.algorithm === r.algorithm}
                    onClick={() => { if (r.found) { onPlan(r); if (!showAll) onRaceRoutes?.(null); } }}
                    style={{ cursor: r.found ? "pointer" : "default" }}>
                    <td>{i === 0 && r.found ? <Trophy size={13} style={{ color: "var(--stop)", verticalAlign: -2 }} /> : "#" + (i + 1)}</td>
                    <th scope="row">
                      {r.label}
                      {r.found && r.cost === bestCost && <span className="optTag">Optimal</span>}
                    </th>
                    <td>{r.found ? number.format(r.cost) : "—"}</td>
                    <td>{number.format(r.nodesExpanded)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </section>
  );
}
