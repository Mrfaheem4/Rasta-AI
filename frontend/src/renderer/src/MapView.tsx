import { type ReactNode, useCallback, useMemo, useState } from "react";
import type { Cell, FleetFrame, Instance, Parcel, SimFrame, TerrainName } from "./api/Types";
import { CityMap } from "./map/CityMap";
import { palette as mapPalette } from "./map/Layout";
import { riskRange } from "./map/Overlays";
import { PixelMap } from "./map/PixelMap";
import type { HoverInfo, MapActors, MapRoute, ParcelMarker, SearchTrace } from "./map/Types";

/** What the map draws for a replay: a single-vehicle sim frame or a fleet-day frame. */
export type MapReplay = SimFrame | FleetFrame;

export type ThemeMode = "glade" | "dark" | "light";

const canvasBg: Record<ThemeMode, string> = {
  glade: "#0a1216",
  dark: "#09090b",
  light: "#e8e8e4",
};

interface MapViewProps {
  instance: Instance;
  theme?: ThemeMode;
  /** Larger text for a projector. */
  present?: boolean;
  routes: Cell[][];
  routeLabel?: string | undefined;
  risk?: (number | null)[][] | undefined;
  /** Raw /plan expansion trace; shown as a search animation when `search` is not given. */
  expanded?: [number, number, number][] | undefined;
  replay?: MapReplay | undefined;
  /** Parcels drawn as small class-coloured crates (schedule screen). */
  parcels?: Parcel[] | undefined;
  /** Chips shown in the bar above the map (route metrics and similar). */
  chips?: ReactNode;
  /** Floating game overlay rendered inside the 3D map container. */
  overlay?: ReactNode;
  /** Animated search run; with `compare` the two play side by side. */
  search?: SearchTrace | undefined;
  compare?: SearchTrace | undefined;
}

const terrainNames: TerrainName[] = ["road", "grass", "mud", "ford"];
export const parcelColors: Record<Parcel["parcelClass"], string> = {
  standard: "#86e5b9", fragile: "#f2c58f", cold_chain: "#9ccdf0", hazmat: "#f0a8b4",
};
const plannedPathColor = "#9ccdf0";

function isFleetFrame(replay: MapReplay): replay is FleetFrame {
  return "vans" in replay;
}

/**
 * The delivery grid as a 3D city (see ./map). This wrapper keeps the dashboard's own top bar,
 * hover readout and legend around the scene and turns each screen's data into map layers.
 */
export function MapView({ instance, theme = "glade", present = false, routes, routeLabel, risk, expanded, replay, parcels, chips, overlay, search, compare }: MapViewProps) {
  const [hover, setHover] = useState<HoverInfo | null>(null);
  const [renderer, setRenderer] = useState<"2d" | "3d">(() => (localStorage.getItem("rasta-map-mode") === "3d" ? "3d" : "2d"));
  const onHover = useCallback((info: HoverInfo | null) => setHover(info), []);
  const fleet = replay && isFleetFrame(replay) ? replay : undefined;
  const sim = replay && !isFleetFrame(replay) ? replay : undefined;

  function switchRenderer(next: "2d" | "3d") {
    setRenderer(next);
    localStorage.setItem("rasta-map-mode", next);
  }

  const trace = useMemo((): SearchTrace | undefined => search ?? (expanded ? {
    label: "Search", found: false, cost: null, path: [], nodesExpanded: expanded.length, expanded,
  } : undefined), [search, expanded]);

  const mapRoutes = useMemo((): MapRoute[] => {
    // the search animation draws its own path, so a static copy would spoil the reveal
    const list: MapRoute[] = trace?.found ? [] : routes.map((path, index) => ({
      path, label: routes.length === 1 ? routeLabel ?? "Route" : "Route " + (index + 1),
      color: mapPalette.route[index % mapPalette.route.length] ?? mapPalette.route[0],
    }));
    if (sim?.plannedPath && sim.plannedPath.length > 1) list.push({ path: sim.plannedPath, label: "Planned path", color: plannedPathColor });
    return list;
  }, [routes, routeLabel, trace, sim?.plannedPath]);

  const actors = useMemo((): MapActors | undefined => {
    if (fleet) return { vans: fleet.vans, rival: fleet.rival, caption: fleet.vans.length + " vans and the rival in slot " + fleet.slot + " turn " + fleet.turn };
    if (sim) return { agent: sim.agent, rival: sim.rival, caption: "vehicle and rival on turn " + sim.step };
    return undefined;
  }, [fleet, sim]);

  const markers = useMemo((): ParcelMarker[] | undefined => parcels?.map((parcel) => ({
    cell: parcel.cell, color: parcelColors[parcel.parcelClass], label: "Parcel " + parcel.id,
  })), [parcels]);

  const describeCell = useCallback((cell: Cell) => {
    const lines: string[] = [];
    const here = (other: Cell) => other[0] === cell[0] && other[1] === cell[1];
    const vans = fleet?.vans.filter((van) => here(van.cell)) ?? [];
    if (vans.length) lines.push(vans.map((van) => "V" + van.id + " (" + van.cargo + " aboard)").join(", "));
    if (sim && here(sim.agent)) lines.push("Vehicle");
    if (replay && here(replay.rival)) lines.push("Rival");
    const parcelsHere = parcels?.filter((parcel) => here(parcel.cell)) ?? [];
    if (parcelsHere.length) lines.push(parcelsHere.map((parcel) => "#" + parcel.id + " " + parcel.parcelClass.replace("_", " ")).join(", "));
    return lines.length ? lines.join(" · ") : null;
  }, [fleet, sim, replay, parcels]);

  const riskSpan = useMemo(() => (risk ? riskRange(risk) : undefined), [risk]);
  const percent = (value: number) => Math.round(value * 100) + "%";

  // the 2D sprites use their own colours for the depot and the tunnel portals
  const flat = renderer === "2d";
  const legend: { label: string; color: string; round: boolean }[] = [
    { label: "depot", color: flat ? "#e08a5a" : mapPalette.depot, round: true },
    { label: "stop", color: mapPalette.stop, round: true },
    ...(parcels?.length ? Object.entries(parcelColors).map(([name, color]) => ({ label: name.replace("_", " "), color, round: false })) : []),
    ...(replay ? [{ label: fleet ? "van" : "vehicle", color: mapPalette.agent, round: true }, { label: "rival", color: mapPalette.rival, round: true }] : []),
    ...mapRoutes.map((route) => ({ label: route.label ?? "Route", color: route.color ?? mapPalette.route[0], round: false })),
  ];

  return (
    <div className="mapArea">
      <div className="mapBar">
        <div className="modeSwitch" role="group" aria-label="Map renderer">
          <button type="button" aria-pressed={renderer === "2d"} onClick={() => switchRenderer("2d")}>2D Pixel</button>
          <button type="button" aria-pressed={renderer === "3d"} onClick={() => switchRenderer("3d")}>3D City</button>
        </div>
        {chips && <div className="inlineMetrics">{chips}</div>}
        <div className="hoverReadout" aria-live="polite">
          {hover ? <>
            <span className="mono">{hover.cell[0]}, {hover.cell[1]}</span>
            <span className={"terrainIcon small " + hover.terrain} aria-hidden />
            <span className="muted">{hover.lines[0] ? hover.lines[0].text + " · " : ""}{hover.terrain}</span>
            <strong className={hover.blocked ? "blockedText" : undefined}>{hover.blocked ? "Impassable" : hover.cost.replace("Entry cost", "Cost")}</strong>
            {hover.lines.slice(1).map((line) => <span key={line.text} className="muted">{line.text}</span>)}
          </> : <span className="muted">Hover a cell to inspect</span>}
        </div>
      </div>
      <div className="mapCenter">
        <div className="mapFrame mapFrame3d">
          {renderer === "2d" ? (
            <PixelMap city={instance} routes={mapRoutes} risk={risk} actors={actors} parcels={markers}
              deliveredMask={sim?.deliveredMask ?? 0}
              search={trace} compare={search ? compare : undefined}
              background={canvasBg[theme]} overlay={overlay} textScale={present ? 1.5 : 1}
              describeCell={describeCell} onHover={onHover} />
          ) : (
            <CityMap city={instance} routes={mapRoutes} risk={risk} actors={actors} parcels={markers} search={trace} compare={search ? compare : undefined}
              background={canvasBg[theme]} overlay={overlay}
              describeCell={describeCell} onHover={onHover} showLegend={false} showTooltip={false} showFrameMeter={false} initialCamera="top" />
          )}
        </div>
      </div>
      <div className="mapBar bottom" aria-label="Map legend">
        {terrainNames.map((name) => (
          <span className="legendItem" key={name}>
            <span className={"terrainIcon small " + name} aria-hidden />{name}<span className="legendCost">{instance.terrainCost[name]}</span>
          </span>
        ))}
        <span className="legendItem"><span className="terrainIcon small obstacle" aria-hidden />obstacle</span>
        <span className="legendItem"><span className="markerIcon portal" style={{ color: flat ? "#6ec4cf" : mapPalette.tunnel[0] }} aria-hidden />tunnel<span className="legendCost">2</span></span>
        {legend.map(({ label, color, round }) => (
          <span className="legendItem" key={label}>
            <span className={round ? "swatch round" : "swatch"} style={{ backgroundColor: color }} />{label}
          </span>
        ))}
        {riskSpan && <span className="legendItem" title="Colours stretch over this slot's delay range">{percent(riskSpan[0])}<span className="riskScale" />{percent(riskSpan[1])} delay</span>}
      </div>
    </div>
  );
}
