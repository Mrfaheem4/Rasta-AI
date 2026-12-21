import React, { useEffect, useState } from "react";

const modes = [
  ["plain", "Plain route"],
  ["riskAware", "Risk-aware route"],
];
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

export function RiskPanel({ active = true, instance, onView, request }) {
  const [slot, setSlot] = useState(2);
  const [stop, setStop] = useState("");
  const [mode, setMode] = useState("riskAware");
  const [overlay, setOverlay] = useState(true);
  const [data, setData] = useState(null);
  const [comparison, setComparison] = useState(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [opened, setOpened] = useState(active);

  useEffect(() => { if (active) setOpened(true); }, [active]);

  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ slot });
    if (stop) params.set("stop", stop);
    setData(null);
    setComparison(null);
    setError("");
    async function load() {
      try {
        const [grid, routes] = await Promise.all([
          request("/risk?slot=" + slot, undefined, controller.signal),
          request("/risk/routes?" + params, undefined, controller.signal),
        ]);
        setData(grid);
        setComparison(routes);
      } catch (problem) {
        if (!controller.signal.aborted) setError(problem.message);
      }
    }
    void load();
    return () => controller.abort();
  }, [opened, request, retry, slot, stop]);

  const route = comparison?.[mode];
  const routeLabel = modes.find(([value]) => value === mode)[1];
  const grid = overlay ? data?.risk : undefined;
  useEffect(() => { onView({ grid, route, routeLabel }); }, [grid, onView, route, routeLabel]);

  const missingData = Boolean(error);

  return (
    <section className="panel riskPanel">
      <div className="statusBanner">
        <h3>Delay risk</h3>
        {comparison && <span className="badge ai">λ = {number.format(comparison.lambda)}</span>}
      </div>

      {error && (
        <div role="alert">
          <p><strong>Risk model data is unavailable.</strong></p>
          <p style={{ marginTop: "0.3rem", opacity: 0.9 }}>{error}</p>
          <button type="button" style={{ marginTop: "0.5rem" }} onClick={() => setRetry(retry + 1)}>Retry</button>
        </div>
      )}

      <label className="riskField">
        <span>Time slot <strong>S{slot}</strong></span>
        <input type="range" min="0" max={(data?.horizonSlots ?? instance.horizonSlots) - 1}
          disabled={missingData} value={slot} onChange={(event) => setSlot(Number(event.target.value))} />
      </label>

      <label className="riskField">
        Delivery stops
        <select value={stop} disabled={missingData} onChange={(event) => setStop(event.target.value)}>
          <option value="">All stops</option>
          {instance.stops.map((cell, index) => (
            <option key={cell.join(",")} value={index + 1}>Stop {index + 1} ({cell.join(", ")})</option>
          ))}
        </select>
      </label>

      <label className="riskCheckbox">
        <input type="checkbox" disabled={missingData} checked={overlay} onChange={(event) => setOverlay(event.target.checked)} />
        Show delay heat map
      </label>

      {overlay && !missingData && (
        <div className="riskScale" aria-label="Delay probability legend">
          <span>0%</span>
          <div className="riskScaleSteps"><span /><span /><span /><span /><span /></div>
          <span>100%</span>
        </div>
      )}

      <div className="routeChoices" role="group" aria-label="Route view">
        {modes.map(([value, label]) => (
          <button key={value} type="button" disabled={missingData} aria-pressed={mode === value} onClick={() => setMode(value)}>
            {label}
          </button>
        ))}
      </div>

      {!error && !comparison && <p role="status" className="muted">Loading risk and routes…</p>}

      {comparison && (
        <table className="routeCosts">
          <thead>
            <tr><th scope="col">Route</th><th scope="col">Base cost</th><th scope="col">Adjusted</th></tr>
          </thead>
          <tbody>
            {modes.map(([value, label]) => (
              <tr key={value} data-selected={mode === value}>
                <th scope="row">{label}</th>
                <td>{number.format(comparison[value].baseCost)}</td>
                <td>{number.format(comparison[value].riskAdjustedCost)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
