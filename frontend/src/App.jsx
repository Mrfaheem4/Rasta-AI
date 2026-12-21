import React, { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { request } from "./api/client.js";
import { MapStage } from "./map/MapStage.jsx";
import { mapPalette, terrainNames } from "./map/pixel.js";
import { StampBar } from "./StampBar.jsx";
import { RoutePanel } from "./panels/RoutePanel.jsx";
import { SchedulePanel } from "./panels/SchedulePanel.jsx";
import { RiskPanel } from "./panels/RiskPanel.jsx";
import { RivalPanel } from "./panels/RivalPanel.jsx";
import { DispatcherPanel } from "./panels/DispatcherPanel.jsx";

const modes = [
  { key: "Route", Panel: RoutePanel },
  { key: "Schedule", Panel: SchedulePanel },
  { key: "Risk", Panel: RiskPanel },
  { key: "Rival", Panel: RivalPanel },
  { key: "Dispatcher", Panel: DispatcherPanel },
];
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

function Stat({ label, value }) {
  return <div className="stat"><span>{label}</span><strong>{value ?? "—"}</strong></div>;
}

function Dock({ mode, plan, risk, replay, instance, theme }) {
  const route = mode === "Risk" ? risk.route : plan;
  const found = route && route.found !== false && route.path;
  const pal = mapPalette(theme);
  return (
    <footer className="dock">
      <div className="stats" role="status">
        {mode === "Rival" ? <>
          <Stat label={replay?.vans ? "Slot" : "Turn"} value={replay ? (replay.vans ? replay.slot : replay.step) : null} />
          {replay?.vans && <Stat label="Turn" value={replay.turn} />}
          <Stat label="Vans" value={replay?.vans?.length ?? (replay?.agent ? 1 : null)} />
        </> : <>
          <Stat label="Route cost" value={found ? number.format(route.baseCost ?? route.cost) : null} />
          <Stat label="Nodes expanded" value={found || route?.nodesExpanded ? number.format(route.nodesExpanded) : null} />
          <Stat label="Stops" value={instance.stops.length} />
        </>}
      </div>
      <ul className="legend" aria-label="Map legend">
        {[...terrainNames, "obstacle"].map((name) => (
          <li key={name}>
            <span className="swatch" style={{ background: pal.terrain[name] }} />
            {name}{instance.terrainCost[name] ? " " + instance.terrainCost[name] : ""}
          </li>
        ))}
        <li><span className="swatch" style={{ background: pal.tunnel }} />tunnel</li>
        <li><span className="swatch" style={{ background: pal.stop }} />stop</li>
        {mode === "Rival" && replay && <li><span className="swatch" style={{ background: pal.rival }} />rival</li>}
      </ul>
    </footer>
  );
}

export function App() {
  const [instance, setInstance] = useState(null);
  const [plan, setPlan] = useState(null);
  const [raceRoutes, setRaceRoutes] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [mode, setMode] = useState("Route");
  const [riskView, setRiskView] = useState({});
  const [replayState, setReplayState] = useState(null);
  const [proposal, setProposal] = useState(null);
  const [online, setOnline] = useState(null);
  const [theme, setTheme] = useState(() => (localStorage.getItem("rasta-theme") === "light" ? "light" : "dark"));
  const activeRisk = mode === "Risk" ? riskView : {};
  const visiblePlan = mode === "Risk" ? activeRisk.route : plan;
  const visiblePath = visiblePlan?.found === false ? null : visiblePlan?.path;
  const replay = replayState?.frame ?? null;
  const activeRoutes = mode === "Rival"
    ? []
    : mode === "Route" && raceRoutes && raceRoutes.length > 0
      ? raceRoutes
      : visiblePath ? [visiblePath] : [];

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("rasta-theme", theme);
  }, [theme]);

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

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brandGroup">
          <h1 className="brandTitle">Rasta AI</h1>
          {instance && <>
            <span className="brandSep" aria-hidden="true">/</span>
            <span className="instanceId" title="Instance ID">{instance.instanceId}</span>
          </>}
        </div>

        <nav className="topNav" aria-label="Operations panels">
          {modes.map(({ key }) => (
            <button key={key} type="button" aria-pressed={mode === key} onClick={() => setMode(key)}>
              {key}
            </button>
          ))}
        </nav>

        <div className="topRight">
          <span className="apiState" title={online ? "API connected" : "API unreachable"}>
            <i className={"dot " + (online === null ? "" : online ? "ok" : "bad")} />
            {online === false ? "Offline" : "API"}
          </span>
          <button type="button" className="iconBtn" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            aria-label={"Switch to " + (theme === "dark" ? "light" : "dark") + " theme"}>
            {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
            {theme === "dark" ? "Light" : "Dark"}
          </button>
        </div>
      </header>

      <div className="workspace">
        <main className="stagePane">
          {loading && <p role="status" className="notice">Loading the delivery grid…</p>}
          {loadError && <div role="alert" className="notice">{loadError} <button type="button" onClick={loadInstance}>Retry</button></div>}
          {instance && <MapStage instance={instance} theme={theme}
            routes={activeRoutes}
            plannedPath={mode === "Rival" ? replayState?.plannedPath : null}
            expanded={mode === "Route" ? plan?.expanded : null}
            replay={mode === "Rival" ? replay : undefined}
            hud={mode === "Rival" ? replayState?.hud : null}
            matchEnd={mode === "Rival" ? replayState?.matchEnd : null}
            onRestartReplay={replayState?.onRestart}
            risk={activeRisk.grid}
            routeLabel={mode === "Risk" ? activeRisk.routeLabel : raceRoutes?.length ? raceRoutes.length + " racing" : plan?.label ? plan.label + " route" : "A* route"} />}
          {instance?.demoNote && <p className="demoNote">{instance.demoNote}</p>}
        </main>

        {instance && <aside className="inspector" aria-label={mode + " panel"}>
          <div className="inspectorBody">
            {modes.map(({ key, Panel: ModePanel }) => (
              <div key={key} hidden={mode !== key}>
                <ModePanel active={mode === key} instance={instance} plan={plan}
                  onView={setRiskView} onReplay={setReplayState} onPlan={setPlan} onRaceRoutes={setRaceRoutes}
                  proposal={proposal} clearProposal={() => setProposal(null)}
                  onSchedule={(result) => { setProposal(result); setMode("Schedule"); }} request={request} />
              </div>
            ))}
          </div>
        </aside>}
      </div>

      {instance && <Dock mode={mode} plan={plan} risk={activeRisk} replay={replay} instance={instance} theme={theme} />}
      <StampBar stamp={instance?.stamp} />
    </div>
  );
}
