import { useState } from "react";
import { palette } from "./Layout";
import type { CityData } from "./Types";

export interface LegendEntry {
  label: string;
  color: string;
  round?: boolean;
}

/** Tiny CSS renderings of each terrain, so the legend shows what the tile looks like, not a flat swatch. */
const terrainIcons = [
  { key: "road", label: "Road" },
  { key: "grass", label: "Grass" },
  { key: "mud", label: "Mud" },
  { key: "ford", label: "Ford" },
] as const;

export function Legend({ city, extra, risk, search }: { city: CityData; extra: LegendEntry[]; risk: boolean; search: string | null }) {
  const [open, setOpen] = useState(true);
  return (
    <div className={"mapLegend glass" + (open ? "" : " closed")}>
      <button type="button" className="legendToggle" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        Legend <span aria-hidden>{open ? "–" : "+"}</span>
      </button>
      {open && <div className="legendBody">
        <div className="legendGroup">
          {terrainIcons.map((item) => (
            <div className="legendRow" key={item.key}>
              <span className={"terrainIcon " + item.key} aria-hidden />
              <span>{item.label}</span>
              <span className="legendCost mono">{city.terrainCost[item.key]}</span>
            </div>
          ))}
          <div className="legendRow">
            <span className="terrainIcon obstacle" aria-hidden />
            <span>Obstacle</span>
            <span className="legendCost">impassable</span>
          </div>
          <div className="legendRow">
            <span className="markerIcon portal" style={{ color: palette.tunnel[0] }} aria-hidden />
            <span>Tunnel portal</span>
            <span className="legendCost mono">{city.tunnelCost ?? 2}</span>
          </div>
        </div>
        <div className="legendGroup">
          <div className="legendRow"><span className="markerIcon hex" style={{ color: palette.depot }} aria-hidden /><span>Depot</span></div>
          <div className="legendRow"><span className="markerIcon gem" style={{ color: palette.stop }} aria-hidden /><span>Delivery stop</span></div>
          {extra.map((entry) => (
            <div className="legendRow" key={entry.label}>
              <span className={entry.round ? "markerIcon dot" : "markerIcon line"} style={{ color: entry.color }} aria-hidden />
              <span>{entry.label}</span>
            </div>
          ))}
        </div>
        {risk && <div className="legendScale">
          <span>Delay risk</span>
          <div className="scaleBar risk" aria-hidden />
          <div className="scaleTicks mono"><span>0%</span><span>100%</span></div>
        </div>}
        {search && <div className="legendScale">
          <span>{search}</span>
          <div className="scaleBar search" aria-hidden />
          <div className="scaleTicks mono"><span>low</span><span>high</span></div>
          <div className="legendRow"><span className="markerIcon frontier" aria-hidden /><span>Frontier (generated, not expanded)</span></div>
        </div>}
        <p className="legendHint">Entry cost is paid when a vehicle enters the cell.</p>
      </div>}
    </div>
  );
}
