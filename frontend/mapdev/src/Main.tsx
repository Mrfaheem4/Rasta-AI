import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { CityMap } from "../../src/renderer/src/map/CityMap";
import type { CityData } from "../../src/renderer/src/map/Types";
import fixture from "../fixtures/Instance.json";
import "./Harness.css";

const stampLine = "Faheem Ahmed Khan (534662) | Abdullah Waleed Ahmed (509666) | Syed Ehtisham Haider Bukhari (511754) | M Rehan Haider (508160)";

type InstancePayload = CityData & { stamp: string };

function Harness() {
  const [instance, setInstance] = useState<InstancePayload>(fixture as unknown as InstancePayload);
  const [source, setSource] = useState("fixture");
  useEffect(() => {
    fetch("/api/instance")
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("HTTP " + response.status))))
      .then((payload: InstancePayload) => { setInstance(payload); setSource("live API"); })
      .catch(() => setSource("fixture (API offline)"));
  }, []);
  return (
    <div className="harness">
      <header>
        <strong>Rasta AI</strong> map preview <span className="muted">instance {instance.instanceId} · {source}</span>
      </header>
      <section className="stage">
        <CityMap city={instance} />
      </section>
      <footer className="stamp">{instance.stamp || stampLine}</footer>
    </div>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<StrictMode><Harness /></StrictMode>);
