import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import type { BackendInfo } from "../../shared/Bridge";
import { api, errorMessage } from "./api/Client";
import type { Cell, Instance, Parcel, PlanResult, RescheduleProposal } from "./api/Types";
import { ClockIcon, CoinIcon, LogoIcon, NodesIcon, PinIcon } from "./Icons";
import { type MapReplay, MapView } from "./MapView";
import { type DrawnRoute, DispatcherPanel } from "./panels/DispatcherPanel";
import { RiskPanel, type RiskView } from "./panels/RiskPanel";
import { RivalPanel } from "./panels/RivalPanel";
import { traceFromPlan } from "./map/SearchLab";
import { type CompareRun, RoutePanel } from "./panels/RoutePanel";
import { SchedulePanel } from "./panels/SchedulePanel";
import { type Screen, Sidebar } from "./Sidebar";
import { StampBar } from "./StampBar";
import { CardHead, Loading, RetryNotice, number } from "./Ui";

const healthPollMs = 10_000;

function Chip({ icon, label, value }: { icon: ReactNode; label: string; value: ReactNode }) {
  return <span className="chip">{icon}<span className="muted">{label}</span><strong>{value}</strong></span>;
}

export function App() {
  const [instance, setInstance] = useState<Instance | null>(null);
  const [loadError, setLoadError] = useState("");
  const [backend, setBackend] = useState<BackendInfo | null>(null);
  const [online, setOnline] = useState(true);
  const [screen, setScreen] = useState<Screen>("routes");
  const [theme, setTheme] = useState<"dark" | "light">(() => (localStorage.getItem("rasta-theme") === "light" ? "light" : "dark"));
  const [plan, setPlan] = useState<PlanResult | null>(null);
  const [planLabel, setPlanLabel] = useState("Search");
  const [comparePlan, setComparePlan] = useState<CompareRun | null>(null);
  const [showExpanded, setShowExpanded] = useState(false);
  const [riskView, setRiskView] = useState<RiskView>({});
  const [replay, setReplay] = useState<MapReplay | null>(null);
  const [dispatchRoute, setDispatchRoute] = useState<DrawnRoute | null>(null);
  const [proposal, setProposal] = useState<RescheduleProposal | null>(null);
  const [scheduleParcels, setScheduleParcels] = useState<Parcel[] | undefined>(undefined);

  // stable trace objects: a new object would restart the search animation
  const searchTrace = useMemo(() => (plan ? traceFromPlan(plan, planLabel) : undefined), [plan, planLabel]);
  const compareTrace = useMemo(() => (comparePlan ? traceFromPlan(comparePlan.plan, comparePlan.label) : undefined), [comparePlan]);

  const loadInstance = useCallback(async () => {
    setLoadError("");
    try {
      setInstance(await api.instance());
    } catch (error) {
      setLoadError("Could not load the delivery grid. " + errorMessage(error));
    }
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("rasta-theme", theme);
  }, [theme]);

  useEffect(() => {
    void loadInstance();
    void window.rasta.backendInfo().then(setBackend);
    const timer = setInterval(() => {
      api.health().then(() => setOnline(true), () => setOnline(false));
    }, healthPollMs);
    return () => clearInterval(timer);
  }, [loadInstance]);

  function changeScreen(next: Screen) {
    if (next === screen) return;
    setRiskView({});
    setReplay(null);
    setScreen(next);
  }

  function openProposal(result: RescheduleProposal) {
    setProposal(result);
    changeScreen("schedule");
  }

  if (!instance) {
    return (
      <div className="shell">
        <div className="fullState">
          <section className="floatCard">
            <CardHead icon={<LogoIcon size={22} />} title="Delivery control tower">Loading the delivery grid</CardHead>
            {loadError ? <RetryNotice message={loadError} onRetry={() => void loadInstance()} /> : <Loading label="Loading the delivery grid" />}
          </section>
        </div>
        <StampBar />
      </div>
    );
  }

  let routes: Cell[][] = [];
  let routeLabel: string | undefined;
  let chips: ReactNode = null;
  if (screen === "routes" && plan?.found) {
    routes = [plan.path];
    routeLabel = "Planned route";
    chips = <>
      <Chip icon={<CoinIcon size={14} />} label="Cost" value={number.format(plan.cost ?? 0)} />
      <Chip icon={<NodesIcon size={14} />} label="Expanded" value={plan.nodesExpanded.toLocaleString()} />
      <Chip icon={<ClockIcon size={14} />} label="Runtime" value={number.format(plan.runtime * 1000) + " ms"} />
    </>;
  } else if (screen === "risk" && riskView.route) {
    routes = [riskView.route.path];
    routeLabel = riskView.routeLabel;
    chips = <>
      <Chip icon={<CoinIcon size={14} />} label="Base cost" value={number.format(riskView.route.baseCost)} />
      <Chip icon={<CoinIcon size={14} />} label="Risk-adjusted" value={number.format(riskView.route.riskAdjustedCost)} />
      <Chip icon={<NodesIcon size={14} />} label="Expanded" value={riskView.route.nodesExpanded.toLocaleString()} />
    </>;
  } else if (screen === "dispatcher" && dispatchRoute) {
    routes = [dispatchRoute.path];
    routeLabel = "Dispatcher route";
    chips = <>
      {dispatchRoute.cost !== undefined && <Chip icon={<CoinIcon size={14} />} label="Cost" value={number.format(dispatchRoute.cost)} />}
      {dispatchRoute.nodesExpanded !== undefined && <Chip icon={<NodesIcon size={14} />} label="Expanded" value={dispatchRoute.nodesExpanded.toLocaleString()} />}
    </>;
  } else if (screen === "fleet" && replay) {
    chips = "vans" in replay
      ? <Chip icon={<ClockIcon size={14} />} label={"Slot " + replay.slot} value={"Turn " + replay.turn} />
      : <Chip icon={<PinIcon size={14} />} label="Turn" value={replay.step} />;
  }

  const meta: Record<Screen, [string, string]> = {
    routes: plan?.found ? ["Cost " + number.format(plan.cost ?? 0), "route ready"] : ["Ready", instance.stops.length + " stops"],
    schedule: proposal ? ["Repair", "proposal open"] : ["CSP", instance.horizonSlots + " slots"],
    risk: screen === "risk" && riskView.grid ? ["Live", "heat map"] : ["Bayes net", "delay map"],
    fleet: replay ? ["Playing", "replay"] : ["Rival", "replay"],
    dispatcher: dispatchRoute ? ["Route", "drawn"] : ["Direct", "tools"],
  };

  return (
    <div className="shell">
      <Sidebar screen={screen} onScreen={changeScreen} meta={meta} backend={backend} online={online} instanceLabel={instance.instanceId}
        theme={theme} onToggleTheme={() => setTheme((prev) => (prev === "dark" ? "light" : "dark"))} />
      <main className="stage">
        <MapView instance={instance} routes={routes} routeLabel={routeLabel} chips={chips}
          risk={screen === "risk" ? riskView.grid : undefined}
          search={screen === "routes" && showExpanded ? searchTrace : undefined}
          compare={screen === "routes" && showExpanded ? compareTrace : undefined}
          parcels={screen === "schedule" ? scheduleParcels : undefined}
          replay={screen === "fleet" ? replay ?? undefined : undefined} />
        <section key={screen} className="floatCard" aria-label="Screen controls">
          {screen === "routes" && <RoutePanel instance={instance} plan={plan} showExpanded={showExpanded} onShowExpanded={setShowExpanded}
            onPlan={(next, label) => { setPlan(next); setPlanLabel(label ?? "Search"); }} compare={comparePlan} onCompare={setComparePlan} />}
          {screen === "schedule" && <SchedulePanel proposal={proposal} clearProposal={() => setProposal(null)} onParcels={setScheduleParcels} />}
          {screen === "risk" && <RiskPanel instance={instance} onView={setRiskView} />}
          {screen === "fleet" && <RivalPanel onReplay={setReplay} />}
          {screen === "dispatcher" && <DispatcherPanel onRoute={setDispatchRoute} onSchedule={openProposal} />}
        </section>
      </main>
      <StampBar stamp={instance.stamp} />
    </div>
  );
}
