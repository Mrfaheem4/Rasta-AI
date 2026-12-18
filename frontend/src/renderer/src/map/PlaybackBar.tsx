import { useMemo, useSyncExternalStore } from "react";
import { FrontierTracker, type PreparedTrace, type SearchPlayback } from "./SearchTimeline";
import type { CityData, SearchColoring } from "./Types";

const speedSteps = [0.25, 0.5, 1, 2, 4, 8];
const colorings: { id: SearchColoring; label: string; hint: string }[] = [
  { id: "g", label: "g cost", hint: "Colour by cheapest cost to reach the cell from the depot" },
  { id: "order", label: "Order", hint: "Colour by expansion order" },
  { id: "layer", label: "Parcels", hint: "Colour by parcels delivered when the cell was expanded" },
];

function TraceCounters({ city, prepared, shown, progress, accent }: {
  city: CityData; prepared: PreparedTrace; shown: number; progress: number; accent: string;
}) {
  const tracker = useMemo(() => new FrontierTracker(city, prepared), [city, prepared]);
  const whole = Math.floor(shown + 1e-6);
  tracker.seek(whole);
  const total = prepared.cells.length;
  const last = whole > 0 ? whole - 1 : -1;
  const lastCell = last >= 0 ? prepared.cells[last] ?? 0 : null;
  const trace = prepared.trace;
  const done = whole >= total;
  return (
    <div className="traceCounters" style={{ ["--trace-accent" as string]: accent }}>
      <div className="traceName"><span className="traceDot" />{trace.label}</div>
      <div className="counter"><span>Expanded</span><strong className="mono">{whole.toLocaleString()}<small>/{total.toLocaleString()}</small></strong></div>
      <div className="counter"><span>Frontier</span><strong className="mono">{done && progress > 0 ? "—" : tracker.open.size.toLocaleString()}</strong></div>
      <div className="counter"><span>g at head</span><strong className="mono">{lastCell === null ? "—" : Math.round(prepared.g[last] ?? 0)}</strong></div>
      <div className="counter"><span>Path cost</span><strong className="mono">{progress > 0 && trace.found ? trace.cost : trace.found ? "…" : "none"}</strong></div>
      <div className="counter muted"><span>Search nodes</span><strong className="mono">{trace.nodesExpanded.toLocaleString()}</strong></div>
    </div>
  );
}

export function PlaybackBar({ city, playback, traces, coloring, onColoring, scaleLabel, beside }: {
  city: CityData; playback: SearchPlayback; traces: PreparedTrace[]; coloring: SearchColoring; onColoring: (value: SearchColoring) => void;
  /** What the colour ramp means, e.g. "g cost". */
  scaleLabel: string;
  /** True when the built-in legend sits to the left, so the bar starts after it. */
  beside: boolean;
}) {
  const snapshot = useSyncExternalStore(playback.subscribe, playback.getSnapshot, playback.getSnapshot);
  const base = Math.max(12, Math.round(Math.max(1, ...traces.map((t) => t.cells.length)) / 8));
  const multiplier = snapshot.speed / base;
  const accents = ["#5ad1c4", "#f2c58f"];
  return (
    <div className={"playbackBar glass" + (beside ? " beside" : "")} role="group" aria-label="Search playback">
      <div className="playbackControls">
        <button type="button" className="iconButton" aria-label="Step back one expansion" onClick={() => playback.step(-1)}>
          <svg viewBox="0 0 16 16" aria-hidden><path d="M4 3v10M13 3 6 8l7 5z" fill="currentColor" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /></svg>
        </button>
        <button type="button" className="iconButton play" aria-label={snapshot.playing ? "Pause" : "Play"} onClick={() => playback.toggle()}>
          {snapshot.playing
            ? <svg viewBox="0 0 16 16" aria-hidden><rect x="4" y="3" width="3" height="10" rx="1" fill="currentColor" /><rect x="9" y="3" width="3" height="10" rx="1" fill="currentColor" /></svg>
            : <svg viewBox="0 0 16 16" aria-hidden><path d="M5 3v10l8-5z" fill="currentColor" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" /></svg>}
        </button>
        <button type="button" className="iconButton" aria-label="Step forward one expansion" onClick={() => playback.step(1)}>
          <svg viewBox="0 0 16 16" aria-hidden><path d="M12 3v10M3 3l7 5-7 5z" fill="currentColor" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /></svg>
        </button>
        <input className="scrub" type="range" min={0} max={snapshot.duration || 1} step={0.001} value={snapshot.time}
          aria-label="Scrub through the search" style={{ ["--fill" as string]: (snapshot.time / (snapshot.duration || 1)) * 100 + "%" }}
          onChange={(event) => { playback.pause(); playback.seek(Number(event.target.value)); }} />
        <label className="speed">
          <span className="visuallyHidden">Speed</span>
          <select value={speedSteps.reduce((best, step) => Math.abs(step - multiplier) < Math.abs(best - multiplier) ? step : best, 1)}
            onChange={(event) => playback.setSpeed(base * Number(event.target.value))}>
            {speedSteps.map((step) => <option key={step} value={step}>{step}×</option>)}
          </select>
          <span className="mono speedRate">{Math.round(snapshot.speed)}/s</span>
        </label>
        <div className="searchScale" aria-label={"Colour scale: low to high " + scaleLabel}>
          <span className="scaleBar search" aria-hidden />
          <span className="scaleCaption">low → high {scaleLabel}</span>
          <span className="markerIcon frontier" aria-hidden /><span className="scaleCaption">frontier</span>
        </div>
        <div className="segmented small" role="group" aria-label="Colour expanded cells by">
          {colorings.map((item) => (
            <button key={item.id} type="button" title={item.hint} aria-pressed={coloring === item.id} onClick={() => onColoring(item.id)}>{item.label}</button>
          ))}
        </div>
      </div>
      <div className="traceRow">
        {traces.map((prepared, index) => (
          <TraceCounters key={index} city={city} prepared={prepared} accent={accents[index] ?? accents[0]!}
            shown={snapshot.shown[index] ?? 0} progress={snapshot.pathProgress[index] ?? 0} />
        ))}
      </div>
    </div>
  );
}
