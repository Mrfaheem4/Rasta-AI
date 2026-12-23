import { type FormEvent, useEffect, useState } from "react";
import { api, errorMessage } from "../api/Client";
import type { Disruption, Instance, TerrainName } from "../api/Types";
import { CardHead, Concept, MetaLine, Notice, number } from "../Ui";

const terrains: TerrainName[] = ["road", "grass", "mud", "ford"];
const singles: { key: string; label: string; step: string; min: number; max?: number }[] = [
  { key: "slipProbability", label: "Slip probability", step: "0.01", min: 0, max: 1 },
  { key: "riskLambda", label: "Risk weight λ", step: "0.01", min: 0 },
  { key: "fleetSize", label: "Vans", step: "1", min: 1, max: 5 },
  { key: "vehicleCapacity", label: "Van capacity", step: "1", min: 1 },
  { key: "chargingBays", label: "Charging bays", step: "1", min: 1 },
  { key: "parcelsPerDay", label: "Parcels per day", step: "1", min: 6, max: 128 },
];
const disruptionLabels: Record<Disruption[1], [string, string]> = {
  rush_parcel: ["Rush parcels", "Parcels"],
  depot_outage: ["Depot outage", "Slots closed"],
  vehicle_breakdown: ["Van breakdown", "Van"],
};

type Draft = Record<string, string>;

/** Every editable value as text, keyed by field. */
function readDraft(instance: Instance): Draft {
  const { project } = instance;
  const draft: Draft = {
    slipProbability: String(instance.slipProbability),
    riskLambda: String(project.riskLambda),
    fleetSize: String(project.fleetSize),
    vehicleCapacity: String(project.vehicleCapacity),
    chargingBays: String(project.chargingBays),
    parcelsPerDay: String(project.parcelsPerDay),
  };
  for (const name of terrains) draft[name] = String(instance.terrainCost[name]);
  instance.stops.forEach(([row, col], index) => {
    draft["row" + index] = String(row);
    draft["col" + index] = String(col);
  });
  project.disruptions.forEach(([slot, , target], index) => {
    draft["slot" + index] = String(slot);
    draft["target" + index] = String(target);
  });
  return draft;
}

/** The overrides for the fields that differ from the current instance. */
function changedFields(instance: Instance, draft: Draft): Record<string, unknown> {
  const saved = readDraft(instance);
  const changed = (key: string) => Number(draft[key]) !== Number(saved[key]);
  const value = (key: string) => Number(draft[key]);
  const overrides: Record<string, unknown> = {};
  for (const { key } of singles) if (changed(key)) overrides[key] = value(key);
  if (terrains.some(changed)) overrides.terrainCost = Object.fromEntries(terrains.map((name) => [name, value(name)]));
  if (instance.stops.some((_, index) => changed("row" + index) || changed("col" + index))) {
    overrides.stops = instance.stops.map((_, index) => [value("row" + index), value("col" + index)]);
  }
  if (instance.project.disruptions.some((_, index) => changed("slot" + index) || changed("target" + index))) {
    overrides.disruptions = instance.project.disruptions.map(([, kind], index) => [value("slot" + index), kind, value("target" + index)]);
  }
  return overrides;
}

async function routeCost(): Promise<number | null> {
  const plan = await api.plan({ algorithm: "astar", heuristic: "tunnelMst" });
  return plan.found ? plan.cost : null;
}

function costText(cost: number | null): string {
  return cost === null ? "no route" : number.format(cost);
}

export function ParametersPanel({ instance, onInstance }: { instance: Instance; onInstance: (instance: Instance) => void }) {
  const [draft, setDraft] = useState(() => readDraft(instance));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");

  useEffect(() => { setDraft(readDraft(instance)); }, [instance]);

  const overrides = changedFields(instance, draft);
  const pending = Object.keys(overrides).length;

  async function change(request: () => Promise<Instance>) {
    setBusy(true);
    setError("");
    setResult("");
    try {
      const before = await routeCost();
      onInstance(await request());
      setResult("A* route cost: " + costText(before) + " → " + costText(await routeCost()));
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) void change(() => api.setParams({ overrides }));
  }

  const input = (key: string, label: string, props: { step?: string; min?: number; max?: number } = {}) => (
    <label className="field" key={key}><span>{label}</span>
      <input className="select" type="number" required step={props.step ?? "1"} min={props.min ?? 0} max={props.max} disabled={busy}
        value={draft[key] ?? ""} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} />
    </label>
  );

  return <>
    <CardHead title="Parameters">
      <MetaLine live={instance.edited.length === 0} items={instance.edited.length
        ? [instance.edited.length + " changed", instance.edited.join(", ")] : ["Official instance", instance.instanceId]} />
    </CardHead>
    <Concept>Change a value and apply it. Every screen and the dispatcher then use the new city, and earlier results are cleared.</Concept>

    <form className="section" onSubmit={submit}>
      <div className="sectionTitle"><h3>Terrain cost</h3><span>Per cell entered</span></div>
      <div className="fieldRow">
        {terrains.map((name) => input(name, name.charAt(0).toUpperCase() + name.slice(1), { step: "any", min: 0.1 }))}
      </div>

      <div className="sectionTitle"><h3>Slip, risk and fleet</h3></div>
      <div className="fieldRow">{singles.map(({ key, label, ...props }) => input(key, label, props))}</div>

      <div className="sectionTitle"><h3>Delivery stops</h3><span>Hover the map to read a cell</span></div>
      <div className="fieldRow">
        {instance.stops.flatMap((_, index) => [
          input("row" + index, "Stop " + (index + 1) + " row", { max: instance.rows - 1 }),
          input("col" + index, "Stop " + (index + 1) + " column", { max: instance.cols - 1 }),
        ])}
      </div>

      <div className="sectionTitle"><h3>Disruptions</h3><span>Used on disrupted days</span></div>
      <div className="fieldRow">
        {instance.project.disruptions.flatMap(([, kind], index) => [
          input("slot" + index, disruptionLabels[kind][0] + " slot", { max: instance.horizonSlots - 1 }),
          input("target" + index, disruptionLabels[kind][1], { min: kind === "vehicle_breakdown" ? 0 : 1 }),
        ])}
      </div>

      <div className="stickyActions">
        {error && <Notice tone="error">{error}</Notice>}
        {result && <Notice tone="ok">{result}</Notice>}
        <button type="submit" className="button primary" disabled={busy || !pending}>{busy ? "Applying…" : "Apply changes"}</button>
        <button type="button" className="button" disabled={busy || !instance.edited.length} onClick={() => void change(() => api.resetParams())}>
          Reset to the official instance
        </button>
      </div>
    </form>
  </>;
}
