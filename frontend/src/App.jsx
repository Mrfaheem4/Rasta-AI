import React, { useEffect, useState } from "react";
import { CalendarClock, MessageSquareText, Moon, Palette, Route as RouteIcon, ShieldAlert, Swords } from "lucide-react";
import { request } from "./api/client.js";
import { MapStage } from "./map/MapStage.jsx";
import { terrainNames, terrainSwatch } from "./map/pixel.js";
import { StampBar } from "./StampBar.jsx";
import { RoutePanel } from "./panels/RoutePanel.jsx";
import { SchedulePanel } from "./panels/SchedulePanel.jsx";
import { RiskPanel } from "./panels/RiskPanel.jsx";
import { RivalPanel } from "./panels/RivalPanel.jsx";
import { DispatcherPanel } from "./panels/DispatcherPanel.jsx";

const modes = [
  { key: "Route", Icon: RouteIcon, Panel: RoutePanel, blurb: "Plan the tour with any search algorithm" },
  { key: "Schedule", Icon: CalendarClock, Panel: SchedulePanel, blurb: "Fleet assignment by van and slot" },
  { key: "Risk", Icon: ShieldAlert, Panel: RiskPanel, blurb: "Delay probabilities and risk-aware routes" },
  { key: "Rival", Icon: Swords, Panel: RivalPanel, blurb: "Replay days against the rival" },
  { key: "Dispatcher", Icon: MessageSquareText, Panel: DispatcherPanel, blurb: "Validated tool requests and repairs" },
];
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

function Stat({ label, value }) {
  return <div className="stat"><span>{label}</span><strong>{value ?? "—"}</strong></div>;
}

function Dock({ mode, plan, risk, replay, instance }) {
  const route = mode === "Risk" ? risk.route : plan;
  const found = route && route.found !== false && route.path;
  return (
    <footer className="dock px">
      <div className="stats" role="status">
        {mode === "Rival" ? <>
          <Stat label={replay?.vans ? "Slot" : "Turn"} value={replay ? (replay.vans ? replay.slot : replay.step) : null} />
          {replay?.vans && <Stat label="Turn" value={replay.turn} />}
          <Stat label="Vans on map" value={replay?.vans?.length ?? (replay?.agent ? 1 : null)} />
        </> : <>
          <Stat label="Route cost" value={found ? number.format(route.baseCost ?? route.cost) : null} />
          <Stat label="Nodes expanded" value={found || route?.nodesExpanded ? number.format(route.nodesExpanded) : null} />
          <Stat label="Stops" value={instance.stops.length} />
        </>}
      </div>
      <ul className="legend" aria-label="Map legend">
        {[...terrainNames, "obstacle"].map((name) => (
          <li key={name}><span className="swatch" style={{ background: terrainSwatch[name] }} />{name}{instance.terrainCost[name] ? " " + instance.terrainCost[name] : ""}</li>
        ))}
        <li><span className="swatch" style={{ background: "#65b1b8" }} />tunnel</li>
        <li><span className="swatch" style={{ background: "#ffc861" }} />stop</li>
        {replay && <li><span className="swatch" style={{ background: "#ff6b7a" }} />rival</li>}
      </ul>
    </footer>
  );
}

export function App() {
  const [instance, setInstance] = useState(null);
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [mode, setMode] = useState("Route");
  const [riskView, setRiskView] = useState({});
  const [replay, setReplay] = useState(null);
  const [proposal, setProposal] = useState(null);
  const [online, setOnline] = useState(null);
  const [theme, setTheme] = useState(() => localStorage.getItem("rasta-theme") ?? "glade");
  const current = modes.find((item) => item.key === mode);
  const activeRisk = mode === "Risk" ? riskView : {};
  const visiblePlan = mode === "Risk" ? activeRisk.route : plan;
  const visiblePath = visiblePlan?.found === false ? null : visiblePlan?.path;

  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem("rasta-theme", theme); }, [theme]);

  async function loadInstance() {
    setLoading(true); setLoadError("");
    try { setInstance(await request("/instance")); setOnline(true); }
    catch { setLoadError("Could not load the grid. Check that the API is running."); setOnline(false); }
    finally { setLoading(false); }
  }
  useEffect(() => { void loadInstance(); }, []);
  useEffect(() => {
    const timer = setInterval(() => request("/health").then(() => setOnline(true), () => setOnline(false)), 15000);
    return () => clearInterval(timer);
  }, []);

  function select(key) {
    if (key === mode) return;
    setMode(key);
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="logo"><span className="logoMark" aria-hidden="true" />
          <div><p className="brand">RASTA AI</p><h1>Delivery Control Tower</h1></div>
        </div>
        <div className="topRight">
          {instance && <span className="chip static">Instance <strong>{instance.instanceId}</strong></span>}
          <span className="chip static" title={online ? "API connected" : "API unreachable"}>
            <i className={"dot " + (online === null ? "" : online ? "ok" : "bad")} />{online === false ? "API offline" : "API"}
          </span>
          <button type="button" className="chip" onClick={() => setTheme(theme === "glade" ? "classic" : "glade")}
            aria-label={"Switch to " + (theme === "glade" ? "classic" : "glade") + " theme"}>
            {theme === "glade" ? <Moon size={14} /> : <Palette size={14} />}{theme === "glade" ? "Glade" : "Classic"}
          </button>
        </div>
      </header>

      <div className="workspace">
        <nav className="rail" aria-label="Operations panels">
          {modes.map(({ key, Icon }) => (
            <button key={key} type="button" aria-pressed={mode === key} onClick={() => select(key)}>
              <Icon size={20} aria-hidden="true" /><span>{key}</span>
            </button>
          ))}
        </nav>

        <main className="stagePane">
          {loading && <p role="status" className="notice px">Loading the delivery grid…</p>}
          {loadError && <div role="alert" className="notice px">{loadError} <button type="button" onClick={loadInstance}>Retry</button></div>}
          {instance && <MapStage instance={instance}
            routes={visiblePath && mode !== "Rival" ? [visiblePath] : []}
            replay={mode === "Rival" ? replay : undefined}
            risk={activeRisk.grid}
            routeLabel={mode === "Risk" ? activeRisk.routeLabel : plan?.label ? plan.label + " route" : "A* route"} />}
          {instance?.demoNote && <p className="demoNote px">{instance.demoNote}</p>}
        </main>

        {instance && <aside className="inspector px" aria-label={current.key + " panel"}>
          <div className="inspectorHead"><h2>{current.key}</h2><p>{current.blurb}</p></div>
          <div className="inspectorBody">
            {modes.map(({ key, Panel: ModePanel }) => (
              <div key={key} hidden={mode !== key}>
                <ModePanel active={mode === key} instance={instance} plan={plan}
                  onView={setRiskView} onReplay={setReplay} onPlan={setPlan}
                  proposal={proposal} clearProposal={() => setProposal(null)}
                  onSchedule={(result) => { setProposal(result); setMode("Schedule"); }} request={request} />
              </div>
            ))}
          </div>
        </aside>}
      </div>

      {instance && <Dock mode={mode} plan={plan} risk={activeRisk} replay={replay} instance={instance} />}
      <StampBar stamp={instance?.stamp} />
    </div>
  );
}
