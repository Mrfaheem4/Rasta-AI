import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { CityMap } from "../../src/renderer/src/map/CityMap";
import { SearchLab, type PlanLike, type SearchRequest } from "../../src/renderer/src/map/SearchLab";
import type { Cell, CityData, MapActors, MapRoute } from "../../src/renderer/src/map/Types";
import fixture from "../fixtures/Instance.json";
import astarFixture from "../fixtures/Plan_astar.json";
import "./Harness.css";

const stampLine = "Faheem Ahmed Khan (534662) | Abdullah Waleed Ahmed (509666) | Syed Ehtisham Haider Bukhari (511754) | M Rehan Haider (508160)";

type InstancePayload = CityData & { stamp: string };
type Scenario = "search" | "plain" | "route" | "risk" | "rival" | "fleet";
interface SimFrame { agent: Cell; rival: Cell; step: number }

async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch("/api" + path, body === undefined ? undefined : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error("HTTP " + response.status);
  return response.json() as Promise<T>;
}

const fixturePlans = import.meta.glob<PlanLike>("../fixtures/Plan_*.json", { eager: true, import: "default" });

/** Live /plan, falling back to the saved fixtures when the API is offline. */
async function planSearch(request: SearchRequest): Promise<PlanLike> {
  try {
    return await api<PlanLike>("/plan", request);
  } catch (problem) {
    const saved = fixturePlans["../fixtures/Plan_" + request.algorithm + ".json"];
    if (saved) return saved;
    throw problem;
  }
}

/** Smooth fake risk field for previewing the overlay when the risk data has not been generated. */
function mockRisk(city: CityData): (number | null)[][] {
  return city.grid.map((cells, row) => cells.map((code, col) => code < 0 ? null
    : Math.min(1, Math.max(0, 0.5 + 0.35 * Math.sin(row * 0.31 + col * 0.12) * Math.cos(col * 0.23 - row * 0.07) + (code === 2 ? 0.15 : 0)))));
}

function Harness() {
  const [instance, setInstance] = useState<InstancePayload>(fixture as unknown as InstancePayload);
  const [source, setSource] = useState("fixture");
  const [scenario, setScenario] = useState<Scenario>(new URLSearchParams(location.search).get("scenario") as Scenario | null ?? "search");
  const [frames, setFrames] = useState<SimFrame[]>([]);
  const [frameIndex, setFrameIndex] = useState(0);
  const [risk, setRisk] = useState<(number | null)[][] | undefined>();

  useEffect(() => {
    api<InstancePayload>("/instance").then((payload) => { setInstance(payload); setSource("live API"); })
      .catch(() => setSource("fixture (API offline)"));
  }, []);

  useEffect(() => {
    if (scenario !== "risk") return;
    api<{ risk: (number | null)[][] }>("/risk?slot=3").then((payload) => setRisk(payload.risk))
      .catch(() => setRisk(mockRisk(instance)));
  }, [scenario, instance]);

  useEffect(() => {
    if (scenario !== "rival" || frames.length) return;
    api<{ frames: SimFrame[] }>("/sim/run", { seed: 3, rival: "blocker" }).then((payload) => { setFrames(payload.frames); setFrameIndex(0); })
      .catch(() => setFrames([]));
  }, [scenario, frames.length]);

  useEffect(() => {
    if ((scenario !== "rival" && scenario !== "fleet") || (scenario === "rival" && !frames.length)) return;
    const timer = window.setInterval(() => setFrameIndex((index) => index + 1), 420);
    return () => window.clearInterval(timer);
  }, [scenario, frames.length]);

  const routes: MapRoute[] = useMemo(() => scenario === "route" || scenario === "risk"
    ? [{ path: astarFixture.path as Cell[], label: "A* route · cost " + astarFixture.cost }] : [], [scenario]);

  const actors: MapActors | undefined = useMemo(() => {
    if (scenario === "rival" && frames.length) {
      const frame = frames[frameIndex % frames.length];
      return frame ? { agent: frame.agent, rival: frame.rival, caption: "turn " + frame.step } : undefined;
    }
    if (scenario === "fleet") {
      const path = astarFixture.path as Cell[];
      const at = (offset: number) => path[(frameIndex + offset) % path.length] ?? instance.start;
      return { vans: [1, 2, 3, 4, 5].map((id) => ({ id, cell: id <= 2 ? instance.start : at(id * 17), cargo: id })), rival: at(40) };
    }
    return undefined;
  }, [scenario, frames, frameIndex, instance.start]);

  return (
    <div className="harness">
      <header>
        <strong>Rasta AI</strong> map preview <span className="muted">instance {instance.instanceId} · {source}</span>
        <nav>
          {(["search", "plain", "route", "risk", "rival", "fleet"] as Scenario[]).map((name) => (
            <button key={name} type="button" aria-pressed={scenario === name} onClick={() => setScenario(name)}>{name}</button>
          ))}
        </nav>
      </header>
      <section className="stage">
        {scenario === "search"
          ? <SearchLab city={instance} plan={planSearch} />
          : <CityMap city={instance} routes={routes} risk={scenario === "risk" ? risk : undefined} actors={actors} />}
      </section>
      <footer className="stamp">{instance.stamp || stampLine}</footer>
    </div>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<StrictMode><Harness /></StrictMode>);
