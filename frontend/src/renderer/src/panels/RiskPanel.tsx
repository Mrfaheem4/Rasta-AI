import { useEffect, useState } from "react";
import { api, errorMessage, isAbort } from "../api/Client";
import type { Instance, RiskEvidence, RiskGrid, RiskRoute, RiskRoutes, Weather } from "../api/Types";
import { RiskIcon } from "../Icons";
import { CardHead, Concept, Loading, MetaLine, Notice, RetryNotice, number } from "../Ui";

type RouteMode = "plain" | "riskAware";
const modes: [RouteMode, string][] = [["plain", "Plain route"], ["riskAware", "Risk-aware route"]];
type Tri = "" | "true" | "false";

export interface RiskView {
  grid?: (number | null)[][] | undefined;
  route?: RiskRoute | undefined;
  routeLabel?: string | undefined;
}

function tri(value: Tri): boolean | undefined {
  return value === "" ? undefined : value === "true";
}

export function RiskPanel({ active = true, instance, onView }: { active?: boolean; instance: Instance; onView: (view: RiskView) => void }) {
  const [slot, setSlot] = useState(2);
  const [stop, setStop] = useState("");
  const [weather, setWeather] = useState<"" | Weather>("");
  const [publicEvent, setPublicEvent] = useState<Tri>("");
  const [sensorOutage, setSensorOutage] = useState<Tri>("");
  const [mode, setMode] = useState<RouteMode>("riskAware");
  const [overlay, setOverlay] = useState(true);
  const [data, setData] = useState<RiskGrid | null>(null);
  const [comparison, setComparison] = useState<RiskRoutes | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [opened, setOpened] = useState(active);

  useEffect(() => { if (active) setOpened(true); }, [active]);

  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    const evidence: RiskEvidence = { weather: weather || undefined, publicEvent: tri(publicEvent), sensorOutage: tri(sensorOutage) };
    setData(null);
    setComparison(null);
    setError("");
    Promise.all([
      api.risk(slot, evidence, controller.signal),
      api.riskRoutes(slot, stop ? Number(stop) : undefined, evidence, controller.signal),
    ]).then(([grid, routes]) => {
      setData(grid);
      setComparison(routes);
    }).catch((problem: unknown) => {
      if (!isAbort(problem)) setError(errorMessage(problem));
    });
    return () => controller.abort();
  }, [opened, publicEvent, retry, sensorOutage, slot, stop, weather]);

  const route = comparison?.[mode];
  const routeLabel = modes.find(([value]) => value === mode)?.[1];
  const grid = overlay ? data?.risk : undefined;
  useEffect(() => { onView({ grid, route, routeLabel }); }, [grid, onView, route, routeLabel]);

  const horizon = data?.horizonSlots ?? instance.horizonSlots;
  const cells = data?.risk.flat().filter((value): value is number => value !== null) ?? [];
  const meanRisk = cells.length ? cells.reduce((sum, value) => sum + value, 0) / cells.length : null;

  const missingData = Boolean(error);

  return <>
    <CardHead icon={<RiskIcon size={20} />} title="Delay risk">
      <MetaLine live items={["Slot " + slot + " of " + (horizon - 1), meanRisk === null ? (missingData ? "Data missing" : "Loading") : "Mean " + Math.round(meanRisk * 100) + "% delay", "Bayesian network"]} />
    </CardHead>
    <Concept>A Bayesian network estimates P(delay) for each cell from the evidence you set. Evidence left unknown is averaged out.</Concept>

    <div className="section">
      <label className="field">
        <span>Time slot <strong>{slot}</strong></span>
        <input className="range" type="range" min={0} max={horizon - 1} disabled={missingData} value={slot} onChange={(event) => setSlot(Number(event.target.value))} />
      </label>
      <label className="field"><span>Delivery stops</span>
        <select className="select" value={stop} disabled={missingData} onChange={(event) => setStop(event.target.value)}>
          <option value="">All stops</option>
          {instance.stops.map((cell, index) => <option key={cell.join(",")} value={index + 1}>Stop {index + 1} ({cell.join(", ")})</option>)}
        </select>
      </label>
    </div>

    <div className="section">
      <div className="sectionTitle"><h3>Evidence</h3><span>Unset values are inferred</span></div>
      <div className="fieldRow three">
        <label className="field"><span>Weather</span>
          <select className="select" value={weather} disabled={missingData} onChange={(event) => setWeather(event.target.value as "" | Weather)}>
            <option value="">Unknown</option><option value="clear">Clear</option><option value="rain">Rain</option>
          </select>
        </label>
        <label className="field"><span>Public event</span>
          <select className="select" value={publicEvent} disabled={missingData} onChange={(event) => setPublicEvent(event.target.value as Tri)}>
            <option value="">Unknown</option><option value="true">Yes</option><option value="false">No</option>
          </select>
        </label>
        <label className="field"><span>Sensor outage</span>
          <select className="select" value={sensorOutage} disabled={missingData} onChange={(event) => setSensorOutage(event.target.value as Tri)}>
            <option value="">Unknown</option><option value="true">Yes</option><option value="false">No</option>
          </select>
        </label>
      </div>
      <label className="check">
        <input type="checkbox" disabled={missingData} checked={overlay} onChange={(event) => setOverlay(event.target.checked)} />
        Show delay heat map
      </label>
    </div>

    <hr className="divider" />
    <div className="section">
      <div className="segmented" role="group" aria-label="Route view">
        {modes.map(([value, label]) => (
          <button key={value} type="button" className="pill" disabled={missingData} aria-pressed={mode === value} onClick={() => setMode(value)}>{label}</button>
        ))}
      </div>
      {error && <RetryNotice message={error} onRetry={() => setRetry(retry + 1)} />}
      {!error && !comparison && <Loading label="Loading risk and routes" />}
      {comparison && <>
        <table className="dataTable">
          <thead><tr><th scope="col">Route</th><th scope="col">Base cost</th><th scope="col">Risk-adjusted</th></tr></thead>
          <tbody>{modes.map(([value, label]) => (
            <tr key={value} data-selected={mode === value}>
              <th scope="row">{label}</th>
              <td>{number.format(comparison[value].baseCost)}</td>
              <td>{number.format(comparison[value].riskAdjustedCost)}</td>
            </tr>
          ))}</tbody>
        </table>
        {comparison.plain.riskAdjustedCost - comparison.riskAware.riskAdjustedCost < 0.01 && <Notice>
          Risk does not change the best route here. It varies little between cells, so raising every cost leaves the same path cheapest.
        </Notice>}
        <p className="hint">Each cell costs base × (1 + λ · P(delay)), with risk weight λ = {number.format(comparison.lambda)}.</p>
      </>}
    </div>
  </>;
}
