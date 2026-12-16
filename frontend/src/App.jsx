import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { MapView } from "./MapView.jsx";
import { StampBar } from "./StampBar.jsx";
import { SchedulePanel } from "./panels/SchedulePanel.jsx";
import { RiskPanel } from "./panels/RiskPanel.jsx";
import { RivalPanel } from "./panels/RivalPanel.jsx";
import { DispatcherPanel } from "./panels/DispatcherPanel.jsx";
import "./dashboard.css";

const panels = { Schedule: SchedulePanel, Risk: RiskPanel, Rival: RivalPanel, Dispatcher: DispatcherPanel };

async function request(path, body, signal) {
  const response = await fetch("/api" + path, body === undefined ? { signal } : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new Error(typeof payload?.detail === "string" ? payload.detail : "The API returned HTTP " + response.status + ".");
  }
  return response.json();
}

function App() {
  const [instance, setInstance] = useState(null);
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [planning, setPlanning] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [planError, setPlanError] = useState("");
  const [panel, setPanel] = useState("Schedule");
  const Panel = panels[panel];
  const [riskView, setRiskView] = useState({});
  const [replay, setReplay] = useState(null);
  const [proposal, setProposal] = useState(null);
  const activeRisk = panel === "Risk" ? riskView : {};
  const visiblePlan = panel === "Risk" ? activeRisk.route : plan;
  const visiblePath = visiblePlan?.found === false ? null : visiblePlan?.path;

  async function loadInstance() {
    setLoading(true);
    setLoadError("");
    try {
      setInstance(await request("/instance"));
    } catch {
      setLoadError("Could not load the grid. Check that the API is running.");
    } finally {
      setLoading(false);
    }
  }

  React.useEffect(() => { void loadInstance(); }, []);

  async function planRoute() {
    setPlanning(true);
    setPlanError("");
    try {
      setPlan(await request("/plan", { algorithm: "astar" }));
    } catch (error) {
      setPlanError("Could not calculate the route. " + error.message);
    } finally {
      setPlanning(false);
    }
  }

  return (
    <>
      <StampBar stamp={instance?.stamp} />
      <main>
        <header className="pageHeader">
          <div><p className="brand">RASTA AI</p><h1>Delivery Control Tower</h1></div>
          {instance && <div className="instance">Instance <strong>{instance.instanceId}</strong></div>}
        </header>
        {loading && <p role="status">Loading the delivery grid…</p>}
        {loadError && <div role="alert">{loadError} <button onClick={loadInstance}>Retry</button></div>}
        {instance && <div className="dashboard">
          <section className="card mapCard" aria-labelledby="map-title">
            <div className="cardHeader"><div><h2 id="map-title">Delivery grid</h2>
              <span className="muted">{instance.rows} × {instance.cols} cells · {instance.stops.length} stops</span>
            </div>{panel !== "Risk" && panel !== "Rival" && <button className="planButton" disabled={planning} onClick={planRoute}>
              {planning ? "Planning…" : "Plan A* route"}
            </button>}</div>
            {instance.demoNote && <p className="muted">{instance.demoNote}</p>}
            <MapView instance={instance} routes={visiblePath && panel !== "Rival" ? [visiblePath] : []} replay={panel === "Rival" ? replay : undefined} risk={activeRisk.grid} routeLabel={activeRisk.routeLabel} />
            {panel !== "Rival" && <div className="metrics" role="status">
              <div><span>Route cost</span><strong>{visiblePath ? (visiblePlan.baseCost ?? visiblePlan.cost) : "—"}</strong></div>
              <div><span>Nodes expanded</span><strong>{visiblePlan?.nodesExpanded ?? "—"}</strong></div>
            </div>}
            {panel !== "Risk" && panel !== "Rival" && plan && !plan.found && <p role="status">No route could reach all stops.</p>}
            {panel !== "Risk" && panel !== "Rival" && planError && <p role="alert">{planError}</p>}
          </section>
          <aside className="card operations">
            <h2>Operations</h2>
            <nav aria-label="Operations panels">
              {Object.keys(panels).map((name) => <button key={name} type="button"
                aria-pressed={panel === name} onClick={() => { if (panel !== name) { setRiskView({}); setReplay(null); setPanel(name); } }}>{name}</button>)}
            </nav>
            <Panel instance={instance} onView={setRiskView} onReplay={setReplay} onPlan={setPlan}
              proposal={proposal} clearProposal={() => setProposal(null)}
              onSchedule={(result) => { setProposal(result); setPanel("Schedule"); }} request={request} />
          </aside>
        </div>}
      </main>
    </>
  );
}

createRoot(document.getElementById("root")).render(<App />);
