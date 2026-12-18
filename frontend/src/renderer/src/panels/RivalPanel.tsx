import { useEffect, useRef, useState } from "react";
import { api, errorMessage, isAbort } from "../api/Client";
import type { DayMetrics, DayMode, FleetEvent, FleetFrame, RivalPolicy, SimFrame } from "../api/Types";
import { PauseIcon, PlayIcon, ReplayIcon, StepIcon, TruckIcon } from "../Icons";
import type { MapReplay } from "../MapView";
import { CardHead, MetaLine, Notice, Stat, number, percent } from "../Ui";

type Episode = { kind: "fleet"; frames: FleetFrame[]; metrics: DayMetrics } | { kind: "single"; frames: SimFrame[]; outcome: SimFrame["outcome"] };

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

function FleetDetails({ frame, metrics }: { frame: FleetFrame; metrics: DayMetrics }) {
  return <>
    <div className="section">
      <div className="sectionTitle"><h3>Day totals</h3><span>{metrics.parcels} parcels</span></div>
      <dl className="statGrid">
        <Stat label="On time">{percent.format(metrics.onTimeRate)}</Stat>
        <Stat label="Delivered">{metrics.delivered} / {metrics.parcels}</Stat>
        <Stat label="Route cost">{number.format(metrics.totalCost)}</Stat>
        <Stat label="Thefts">{metrics.thefts}</Stat>
        <Stat label="Rival blocks">{metrics.rivalBlocks}</Stat>
        <Stat label="Replans">{metrics.replans}</Stat>
        <Stat label="Slips">{metrics.slips}</Stat>
        <Stat label="Late">{metrics.late}</Stat>
        <Stat label="Deferred">{metrics.deferred}</Stat>
      </dl>
    </div>
    <div className="section">
      <div className="sectionTitle"><h3>Events this frame</h3><span>{frame.events.length}</span></div>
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

export function RivalPanel({ onReplay }: { onReplay: (frame: MapReplay | null) => void }) {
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
  const positionLabel = fleetFrame
    ? "Slot " + fleetFrame.slot + " · Turn " + fleetFrame.turn
    : "Turn " + index + " of " + last;

  useEffect(() => () => activeRequest.current?.abort(), []);
  useEffect(() => { onReplay(frame ?? null); }, [frame, onReplay]);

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
        const result = await api.simRun({ rival, seed: 0, maxSteps: 60 }, controller.signal);
        setEpisode({ kind: "single", frames: result.frames, outcome: result.outcome });
        return;
      }
      const result = await api.day(scheduler, 0, disrupted, controller.signal);
      if (result.status === "completed") {
        setEpisode({ kind: "fleet", frames: result.log, metrics: result.metrics });
      } else if (result.status === "limit") {
        setNotice("The scheduler reached its search limit before finding a valid day.");
      } else {
        const count = result.emptyDomains.length;
        setNotice(count ? "No fleet-day replay is available. " + count + " parcels have no legal assignment under the strict CSP budget. Try the round-robin baseline."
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
    : episode ? ["Replay loaded", episode.frames.length + " turns", "Outcome " + (episode.outcome ?? "open")]
    : [fleet ? "Five vans, one rival" : "One vehicle, one rival", "Seed 0"];

  return <>
    <CardHead icon={<TruckIcon size={22} />} title="Fleet day">
      <MetaLine live={Boolean(episode)} items={headItems} />
    </CardHead>

    <div className="section">
      <div className="segmented" role="group" aria-label="Replay source">
        <button type="button" className="pill" aria-pressed={fleet} onClick={() => { resetReplay(); setSource("fleet"); }}>Fleet day</button>
        <button type="button" className="pill" aria-pressed={!fleet} onClick={() => { resetReplay(); setSource("single"); }}>Single vehicle</button>
      </div>
      {fleet ? <div className="fieldRow">
        <label className="field"><span>Dispatch method</span>
          <select className="select" value={scheduler} disabled={loading} onChange={(event) => { resetReplay(); setScheduler(event.target.value as DayMode); }}>
            <option value="roundRobin">Round-robin</option>
            <option value="csp">CSP solver</option>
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
          <option value="blocker">Blocker (minimax)</option>
          <option value="passive">Passive</option>
        </select>
      </label>}
      <button type="button" className="button primary" disabled={loading} onClick={() => void loadEpisode()}>
        {loading ? "Simulating…" : fleet ? "Run fleet day" : "Run 60-turn preview"}
      </button>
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
      {episode.kind === "fleet" && fleetFrame ? <FleetDetails frame={fleetFrame} metrics={episode.metrics} />
        : episode.kind === "single" ? <SingleDetails frames={episode.frames} index={index} /> : null}
    </>}
  </>;
}
