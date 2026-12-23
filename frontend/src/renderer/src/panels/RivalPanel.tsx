import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, errorMessage, isAbort } from "../api/Client";
import type { DayMetrics, DayMode, FleetEvent, FleetFrame, ParcelOutcome, Instance, RivalPolicy, SimFrame } from "../api/Types";
import { PauseIcon, PlayIcon, ReplayIcon, StepIcon, TruckIcon } from "../Icons";
import type { MapReplay } from "../MapView";
import { CardHead, Concept, MetaLine, Notice, Stat, TimedLoading, number, percent } from "../Ui";

type Episode = { kind: "fleet"; frames: FleetFrame[]; metrics: DayMetrics; outcomes: ParcelOutcome[] } | { kind: "single"; frames: SimFrame[]; outcome: SimFrame["outcome"] };

export interface HudMetric {
  label: string;
  value: string | number;
  tone?: "ok" | "warn" | "bad";
}

export interface EventCallout {
  text: string;
  tone: "ok" | "warn" | "bad" | "info";
}

export interface MatchEnd {
  title: string;
  tone: "ok" | "warn" | "bad";
  summary: string;
}

export interface ReplayBundle {
  frame: MapReplay;
  hud: HudMetric[];
  callouts: EventCallout[];
  matchEnd: MatchEnd | null;
  onRestart: () => void;
}

function popcount(mask: number): number {
  let n = mask || 0;
  let c = 0;
  while (n) { c += n & 1; n >>= 1; }
  return c;
}

export function fleetEventLabel(event: FleetEvent): string {
  switch (event.type) {
    case "disruption": return {
      rush_parcel: event.target + " rush parcels arrived",
      depot_outage: "Depot closed for " + event.target + " slot(s)",
      vehicle_breakdown: "V" + event.target + " broke down",
    }[event.kind] ?? event.kind;
    case "reschedule": return event.reassigned + " reassigned · " + event.deferred.length + " deferred";
    case "slotStart": return "Slot started";
    case "loaded": return "V" + event.vehicle + " loaded " + event.parcels.map((id) => "P" + id).join(", ");
    case "delivered": return "V" + event.vehicle + " delivered P" + event.parcel;
    case "theft": return "Rival stole P" + event.parcel + " from V" + event.vehicle;
    case "blocked": return "Rival blocked V" + event.vehicle;
    case "slip": return "V" + event.vehicle + " slipped (" + event.action + ")";
    case "replan": return "V" + event.vehicle + " replanned";
  }
}

const eventColor: Partial<Record<FleetEvent["type"], string>> = {
  delivered: "var(--accent)", theft: "var(--rose)", blocked: "var(--rose)", disruption: "var(--peach)",
  reschedule: "var(--peach)", slip: "var(--sky)", replan: "var(--lavender)",
};

function calloutTone(type: FleetEvent["type"]): EventCallout["tone"] {
  if (type === "delivered") return "ok";
  if (type === "theft" || type === "blocked") return "bad";
  if (type === "slip" || type === "disruption" || type === "reschedule") return "warn";
  return "info";
}

interface DayCounts {
  delivered: number;
  onTime: number;
  thefts: number;
  blocks: number;
  slips: number;
  replans: number;
}

/** What has happened from the first frame up to and including `index`. */
function countEvents(frames: FleetFrame[], outcomes: ParcelOutcome[], index: number): DayCounts {
  const onTime = new Set(outcomes.filter((item) => item.onTime).map((item) => item.parcel));
  const counts: DayCounts = { delivered: 0, onTime: 0, thefts: 0, blocks: 0, slips: 0, replans: 0 };
  for (const event of frames.slice(0, index + 1).flatMap((item) => item.events)) {
    if (event.type === "delivered") {
      counts.delivered += 1;
      if (onTime.has(event.parcel)) counts.onTime += 1;
    } else if (event.type === "theft") counts.thefts += 1;
    else if (event.type === "blocked") counts.blocks += 1;
    else if (event.type === "slip") counts.slips += 1;
    else if (event.type === "replan") counts.replans += 1;
  }
  return counts;
}

function FleetDetails({ frame, metrics, counts, ended }: { frame: FleetFrame; metrics: DayMetrics; counts: DayCounts; ended: boolean }) {
  return <>
    <div className="section">
      <div className="sectionTitle"><h3>So far today</h3><span>{metrics.parcels} parcels</span></div>
      <dl className="statGrid">
        <Stat label="Delivered">{counts.delivered} / {metrics.parcels}</Stat>
        <Stat label="On time">{counts.onTime}</Stat>
        <Stat label="Thefts">{counts.thefts}</Stat>
        <Stat label="Rival blocks">{counts.blocks}</Stat>
        <Stat label="Slips">{counts.slips}</Stat>
        <Stat label="Replans">{counts.replans}</Stat>
      </dl>
    </div>
    {ended && <div className="section">
      <div className="sectionTitle"><h3>End of day</h3></div>
      <dl className="statRow">
        <Stat label="On-time rate">{percent.format(metrics.onTimeRate)}</Stat>
        <Stat label="Late">{metrics.late}</Stat>
        <Stat label="Deferred">{metrics.deferred}</Stat>
        <Stat label="Route cost">{number.format(metrics.totalCost)}</Stat>
      </dl>
    </div>}
    <div className="section">
      <div className="sectionTitle"><h3>Event feed</h3><span>{frame.events.length}</span></div>
      {frame.events.length > 0 ? <ul className="eventList">
        {frame.events.map((event, index) => (
          <li key={index}><span className="swatch round" style={{ backgroundColor: eventColor[event.type] ?? "var(--textFaint)" }} />{fleetEventLabel(event)}</li>
        ))}
      </ul> : <p className="hint">No events on this frame.</p>}
    </div>
  </>;
}

function SingleDetails({ frames, index }: { frames: SimFrame[]; index: number }) {
  const frame = frames[index];
  if (!frame) return null;
  const played = frames.slice(0, index + 1);
  const status = [frame.action, frame.slipped && "slip", frame.theft && "theft", frame.done && frame.outcome].filter(Boolean).join(" · ");
  return <>
    <dl className="statRow">
      <Stat label="Cost">{number.format(frame.cost)}</Stat>
      <Stat label="Slips">{played.filter((item) => item.slipped).length}</Stat>
      <Stat label="Thefts">{played.filter((item) => item.theft).length}</Stat>
      <Stat label="Mode">{frame.mode}</Stat>
    </dl>
    <p className="body">{status ? "Turn " + frame.step + ": " + status : "Ready to play."}</p>
  </>;
}

export function RivalPanel({ active = true, instance, onReplay }: {
  active?: boolean;
  instance: Instance;
  onReplay: (bundle: ReplayBundle | null) => void;
}) {
  const [episode, setEpisode] = useState<Episode | null>(null);
  const [source, setSource] = useState<"fleet" | "single">("fleet");
  const [disrupted, setDisrupted] = useState(false);
  const [scheduler, setScheduler] = useState<DayMode>("roundRobin");
  const [rival, setRival] = useState<RivalPolicy>("blocker");
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const activeRequest = useRef<AbortController | null>(null);
  const fleet = source === "fleet";
  const frames: MapReplay[] = episode?.frames ?? [];
  const last = Math.max(0, frames.length - 1);
  const frame = frames[index];
  const disruptionFrames = episode?.kind === "fleet" && disrupted
    ? episode.frames.flatMap((item, frameIndex) => item.events
      .filter((event) => event.type === "disruption")
      .map((event) => ({ frameIndex, slot: item.slot, event })))
    : [];
  const running = playing && index < last;
  const fleetFrame = episode?.kind === "fleet" ? episode.frames[index] : undefined;
  const counts = useMemo(
    () => (episode?.kind === "fleet" ? countEvents(episode.frames, episode.outcomes, index) : null), [episode, index]);
  const positionLabel = fleetFrame
    ? "Slot " + fleetFrame.slot + " · Turn " + fleetFrame.turn
    : "Turn " + index + " of " + last;

  const restart = useCallback(() => {
    setIndex(0);
    setPlaying(true);
  }, []);

  const bundle = useMemo((): ReplayBundle | null => {
    if (!frame || !episode) return null;
    if (episode.kind === "fleet" && fleetFrame && counts) {
      const m = episode.metrics;
      const hud: HudMetric[] = [
        { label: "Slot", value: "S" + fleetFrame.slot },
        { label: "Turn", value: fleetFrame.turn },
        { label: "Delivered", value: counts.delivered + "/" + m.parcels, tone: "ok" },
        { label: "Thefts", value: counts.thefts, tone: counts.thefts > 0 ? "bad" : undefined },
      ];
      const callouts: EventCallout[] = fleetFrame.events
        .filter((e) => e.type !== "slotStart" && e.type !== "replan" && e.type !== "loaded")
        .slice(0, 4)
        .map((e) => ({ text: fleetEventLabel(e), tone: calloutTone(e.type) }));
      const matchEnd: MatchEnd | null = index === last ? {
        title: "Day complete",
        tone: m.onTimeRate >= 0.5 ? "ok" : "warn",
        summary: percent.format(m.onTimeRate) + " on time · " + m.delivered + "/" + m.parcels + " delivered · " + m.thefts + " thefts",
      } : null;
      return { frame, hud, callouts, matchEnd, onRestart: restart };
    }
    const simFrame = episode.kind === "single" ? episode.frames[index] : undefined;
    if (!simFrame) return null;
    const delivered = popcount(simFrame.deliveredMask);
    const carried = popcount(simFrame.carriedMask);
    const slipRate = Math.min(instance.slipCap, instance.slipProbability + instance.slipPerParcel * carried);
    const thefts = episode.kind === "single" ? episode.frames.slice(0, index + 1).filter((f) => f.theft).length : 0;
    const hud: HudMetric[] = [
      { label: "Turn", value: simFrame.step + "/" + last },
      { label: "Stops", value: delivered + "/" + instance.stops.length, tone: delivered === instance.stops.length ? "ok" : undefined },
      { label: "Slip", value: Math.round(slipRate * 100) + "%", tone: slipRate >= 0.35 ? "warn" : undefined },
      { label: "Thefts", value: thefts, tone: thefts > 0 ? "bad" : undefined },
    ];
    const callouts: EventCallout[] = [];
    if (simFrame.theft) callouts.push({ text: "Rival stole a parcel!", tone: "bad" });
    if (simFrame.slipped) callouts.push({ text: "Vehicle slipped (" + (simFrame.action ?? "move") + ")", tone: "warn" });
    if (simFrame.mode === "contest") callouts.push({ text: "Contesting rival", tone: "info" });
    const matchEnd: MatchEnd | null = index === last && simFrame.done ? {
      title: { win: "Victory", draw: "Draw", loss: "Defeat", unfinished: "Preview over" }[simFrame.outcome ?? "unfinished"],
      tone: simFrame.outcome === "win" ? "ok" : simFrame.outcome === "loss" ? "bad" : "warn",
      summary: "Cost " + simFrame.cost + " · " + delivered + "/" + instance.stops.length + " stops · " + thefts + " thefts",
    } : null;
    return { frame, hud, callouts, matchEnd, onRestart: restart };
  }, [counts, episode, fleetFrame, frame, index, instance, last, restart]);

  useEffect(() => () => activeRequest.current?.abort(), []);
  useEffect(() => { if (!active) setPlaying(false); }, [active]);
  useEffect(() => { onReplay(bundle); }, [bundle, onReplay]);

  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => setIndex(index + 1), 500 / speed);
    return () => clearTimeout(timer);
  }, [index, running, speed]);

  function resetReplay() {
    activeRequest.current?.abort();
    setLoading(false);
    setPlaying(false);
    setEpisode(null);
    setIndex(0);
    setError("");
    setNotice("");
  }

  async function loadEpisode() {
    resetReplay();
    const controller = new AbortController();
    activeRequest.current = controller;
    setLoading(true);
    try {
      if (!fleet) {
        // Fetch the game in short chunks: a full game can outlast the request timeout. Playback can start at once.
        const start = await api.simStart({ rival, seed: 0 }, controller.signal);
        let frames = [start.frame];
        let done = start.frame.done;
        while (!done) {
          const step = await api.simStep(start.simId, 20, controller.signal);
          frames = [...frames, ...step.frames];
          const latest = frames[frames.length - 1];
          done = !latest || latest.done || step.frames.length === 0;
          setEpisode({ kind: "single", frames, outcome: latest?.outcome });
        }
        return;
      }
      const result = await api.day(scheduler, 0, disrupted, controller.signal);
      if (result.status === "completed") {
        setEpisode({ kind: "fleet", frames: result.log, metrics: result.metrics, outcomes: result.outcomes });
      } else if (result.status === "limit") {
        setNotice("The scheduler reached its search limit before finding a valid day.");
      } else {
        const count = result.emptyDomains.length;
        setNotice(count ? "No fleet-day replay is available. " + count + " parcels have no legal van and slot. Try the round-robin baseline."
          : "No fleet-day replay is available under the current scheduling constraints.");
      }
    } catch (problem) {
      if (!isAbort(problem)) setError(errorMessage(problem));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  const headItems = episode?.kind === "fleet"
    ? ["Replay loaded", episode.frames.length + " frames", disrupted ? "Disrupted day" : "Normal day"]
    : episode ? ["Replay loaded", episode.frames.length + " turns", loading ? "Still simulating" : episode.outcome === "unfinished" ? "Preview, not a full game" : "Outcome " + (episode.outcome ?? "open")]
    : [fleet ? instance.project.fleetSize + " vans, one rival" : "One vehicle, one rival", "Seed 0"];

  return <>
    <CardHead icon={<TruckIcon size={20} />} title="Fleet">
      <MetaLine live={Boolean(episode)} items={headItems} />
    </CardHead>
    <Concept>{fleet
      ? "The vans follow A* routes through the day and replan after a slip, a block or a theft."
      : "The rival uses Alpha-Beta search to block and steal. The van follows its A* route and searches too when the rival is next to it."}</Concept>

    <div className="section">
      <div className="segmented" role="group" aria-label="Replay source">
        <button type="button" className="pill" aria-pressed={fleet} onClick={() => { resetReplay(); setSource("fleet"); }}>Fleet day</button>
        <button type="button" className="pill" aria-pressed={!fleet} onClick={() => { resetReplay(); setSource("single"); }}>Single vehicle</button>
      </div>
      {fleet ? <div className="fieldRow">
        <label className="field"><span>Dispatch method</span>
          <select className="select" value={scheduler} disabled={loading} onChange={(event) => { resetReplay(); setScheduler(event.target.value as DayMode); }}>
            <option value="roundRobin">C0 · Round-robin</option>
            <option value="csp">C1 · CSP schedule</option>
            <option value="riskAware">C2 · CSP + risk</option>
          </select>
        </label>
        <label className="field"><span>Day scenario</span>
          <select className="select" value={disrupted ? "disrupted" : "normal"} disabled={loading}
            onChange={(event) => { resetReplay(); setDisrupted(event.target.value === "disrupted"); }}>
            <option value="normal">Normal day</option>
            <option value="disrupted">Disrupted day</option>
          </select>
        </label>
      </div> : <label className="field"><span>Rival policy</span>
        <select className="select" value={rival} disabled={loading} onChange={(event) => { resetReplay(); setRival(event.target.value as RivalPolicy); }}>
          <option value="blocker">Blocker (Alpha-Beta)</option>
          <option value="passive">Passive</option>
        </select>
      </label>}
      <button type="button" className="button primary" disabled={loading} onClick={() => void loadEpisode()}>
        {loading ? "Simulating…" : fleet ? "Run fleet day" : "Run full game"}
      </button>
      {loading && <TimedLoading label="Running simulation…" />}
      {error && <Notice tone="error">{error}</Notice>}
      {notice && <Notice tone="warn">{notice}</Notice>}
    </div>

    {frame && episode && <>
      <hr className="divider" />
      <div className="section">
        <div className="sectionTitle"><h3>Playback</h3><span>{positionLabel}</span></div>
        <div className="transport">
          <button type="button" className="pill iconButton" aria-label={running ? "Pause" : index === last ? "Replay" : "Play"} onClick={() => {
            if (index === last) setIndex(0);
            setPlaying(!running);
          }}>{running ? <PauseIcon size={16} /> : index === last ? <ReplayIcon size={16} /> : <PlayIcon size={16} />}</button>
          <button type="button" className="pill iconButton" aria-label="Step" disabled={index === last} onClick={() => { setPlaying(false); setIndex(index + 1); }}>
            <StepIcon size={16} />
          </button>
          <div className="segmented" role="group" aria-label="Playback speed">
            {[1, 2, 4].map((value) => (
              <button key={value} type="button" className="pill" aria-pressed={speed === value} onClick={() => setSpeed(value)}>{value}×</button>
            ))}
          </div>
        </div>
        <label className="field"><span>Frame <strong>{index + 1} / {frames.length}</strong></span>
          <input className="range" type="range" min={0} max={last} value={index} onChange={(event) => { setPlaying(false); setIndex(Number(event.target.value)); }} />
        </label>
        {disruptionFrames.length > 0 && <nav className="timeline" aria-label="Disruption timeline">
          {disruptionFrames.map(({ frameIndex, slot, event }) => (
            <button key={frameIndex} type="button" className="pill" aria-pressed={index === frameIndex}
              onClick={() => { setPlaying(false); setIndex(frameIndex); }}>Slot {slot} · {fleetEventLabel(event)}</button>
          ))}
        </nav>}
      </div>
      {episode.kind === "fleet" && fleetFrame && counts ? <FleetDetails frame={fleetFrame} metrics={episode.metrics} counts={counts} ended={index === last} />
        : episode.kind === "single" ? <SingleDetails frames={episode.frames} index={index} /> : null}
    </>}
  </>;
}
