import React, { useEffect, useRef, useState } from "react";

const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 1 });
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

function fleetEventLabel(event) {
  const vehicle = event.vehicle === undefined ? "" : "V" + event.vehicle;
  switch (event.type) {
    case "disruption": return {
      rush_parcel: event.target + " rush parcels arrived",
      depot_outage: "Depot closed for " + event.target + " slot(s)",
      vehicle_breakdown: "V" + event.target + " broke down",
    }[event.kind] ?? event.kind;
    case "reschedule": return event.reassigned + " reassigned · " + event.deferred.length + " deferred";
    case "slotStart": return "Slot started";
    case "loaded": return vehicle + " loaded " + event.parcels.map((id) => "P" + id).join(", ");
    case "delivered": return vehicle + " delivered P" + event.parcel;
    case "theft": return "Rival stole P" + event.parcel + " from " + vehicle;
    case "blocked": return "Rival blocked " + vehicle;
    case "slip": return vehicle + " slipped (" + event.action + ")";
    case "replan": return vehicle + " replanned";
    default: return event.type;
  }
}

function FleetDetails({ frame, metrics }) {
  return <>
    <h4 className="replayHeading">Day totals</h4>
    <dl className="replayStats">
      <div><dt>On time</dt><dd>{percent.format(metrics.onTimeRate)}</dd></div>
      <div><dt>Delivered</dt><dd>{metrics.delivered} / {metrics.parcels}</dd></div>
      <div><dt>Route cost</dt><dd>{number.format(metrics.totalCost)}</dd></div>
      <div><dt>Thefts</dt><dd>{metrics.thefts}</dd></div>
      <div><dt>Rival blocks</dt><dd>{metrics.rivalBlocks}</dd></div>
      <div><dt>Replans</dt><dd>{metrics.replans}</dd></div>
      {metrics.deferred > 0 && <div><dt>Deferred</dt><dd>{metrics.deferred}</dd></div>}
    </dl>
    <h4 className="replayHeading">Events on this frame</h4>
    {frame.events.length > 0 ? <ul className="fleetEvents">
      {frame.events.map((event, index) => <li key={index}>{fleetEventLabel(event)}</li>)}
    </ul> : <p className="muted">No events on this frame.</p>}
  </>;
}

function SingleVehicleDetails({ frame, frames, index }) {
  const played = frames.slice(0, index + 1);
  return <>
    <dl className="replayStats">
      <div><dt>Cost</dt><dd>{frame.cost}</dd></div>
      <div><dt>Slips</dt><dd>{played.filter((item) => item.slipped).length}</dd></div>
      <div><dt>Thefts</dt><dd>{played.filter((item) => item.theft).length}</dd></div>
    </dl>
    <p>{[frame.action, frame.slipped && "Slip", frame.theft && "Theft", frame.done && frame.outcome]
      .filter(Boolean).join(" · ") || "Ready to play."}</p>
  </>;
}

export function RivalPanel({ onReplay, request }) {
  const [episode, setEpisode] = useState(null);
  const [source, setSource] = useState("fleet");
  const [disrupted, setDisrupted] = useState(false);
  const [scheduler, setScheduler] = useState("roundRobin");
  const [rival, setRival] = useState("blocker");
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const activeRequest = useRef(null);
  const fleet = source === "fleet";
  const frames = episode?.frames ?? [];
  const last = Math.max(0, frames.length - 1);
  const frame = frames[index];
  const disruptionFrames = fleet && disrupted
    ? frames.flatMap((item, frameIndex) => item.events
      .filter((event) => event.type === "disruption")
      .map((event) => ({ frameIndex, slot: item.slot, event })))
    : [];
  const running = playing && index < last;
  const positionLabel = fleet && frame
    ? "Slot " + frame.slot + " · Turn " + frame.turn + " · Frame " + (index + 1) + " of " + frames.length
    : "Turn " + (frame?.step ?? 0) + " of " + last;

  useEffect(() => () => activeRequest.current?.abort(), []);
  useEffect(() => { onReplay(frame); }, [frame, onReplay]);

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
        const result = await request("/sim/run", { rival, seed: 0, maxSteps: 60 }, controller.signal);
        if (!controller.signal.aborted) setEpisode(result);
        return;
      }

      const result = await request("/day?mode=" + scheduler + "&seed=0&disrupted=" + disrupted, undefined, controller.signal);
      if (controller.signal.aborted) return;
      if (result.status === "completed") {
        setEpisode({ frames: result.log, metrics: result.metrics });
      } else if (result.status === "limit") {
        setNotice("The scheduler reached its search limit before finding a valid day.");
      } else {
        const count = result.emptyDomains.length;
        setNotice(count ? "No fleet-day replay is available. " + count + " parcels have no legal assignment."
          : "No fleet-day replay is available under the current scheduling constraints.");
      }
    } catch (problem) {
      if (!controller.signal.aborted) setError(problem.message);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  return (
    <section className="panel riskPanel">
      <h3>Rival replay</h3>
      <label className="riskField">
        Replay source
        <select value={source} onChange={(event) => { resetReplay(); setSource(event.target.value); }}>
          <option value="fleet">Fleet day</option>
          <option value="single">Single vehicle</option>
        </select>
      </label>
      {fleet ? <label className="riskField">
        Dispatch method
        <select value={scheduler} disabled={loading} onChange={(event) => {
          resetReplay();
          setScheduler(event.target.value);
        }}>
          <option value="roundRobin">Round-robin baseline</option>
          <option value="csp">CSP schedule</option>
        </select>
      </label> : <label className="riskField">
        Rival policy
        <select value={rival} disabled={loading} onChange={(event) => {
          resetReplay();
          setRival(event.target.value);
        }}>
          <option value="blocker">Blocker</option>
          <option value="passive">Passive</option>
        </select>
      </label>}
      {fleet && <label className="riskField">
        Day scenario
        <select value={disrupted ? "disrupted" : "normal"} disabled={loading} onChange={(event) => {
          resetReplay();
          setDisrupted(event.target.value === "disrupted");
        }}>
          <option value="normal">Normal day</option>
          <option value="disrupted">Disrupted day</option>
        </select>
      </label>}
      <button type="button" disabled={loading} onClick={loadEpisode}>
        {loading ? "Simulating…" : fleet ? "Run fleet day" : "Run 60-turn preview"}
      </button>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {frame && <>
        <div className="routeChoices" aria-label="Playback controls" role="group">
          <button type="button" onClick={() => {
            if (index === last) setIndex(0);
            setPlaying(!running);
          }}>{running ? "Pause" : index === last ? "Replay" : "Play"}</button>
          <button type="button" disabled={index === last} onClick={() => {
            setPlaying(false);
            setIndex(index + 1);
          }}>Step</button>
        </div>
        <label className="riskField">Playback speed
          <select value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
            <option value="1">1×</option><option value="2">2×</option><option value="4">4×</option>
          </select>
        </label>
        <label className="riskField">{positionLabel}
          <input type="range" min="0" max={last} value={index} onChange={(event) => {
            setPlaying(false);
            setIndex(Number(event.target.value));
          }} />
        </label>
        {disruptionFrames.length > 0 && <nav aria-label="Disruption timeline">
          {disruptionFrames.map(({ frameIndex, slot, event }) => (
            <button key={frameIndex} type="button" onClick={() => {
              setPlaying(false);
              setIndex(frameIndex);
            }}>Slot {slot} · {fleetEventLabel(event)}</button>
          ))}
        </nav>}
        {fleet ? <FleetDetails frame={frame} metrics={episode.metrics} />
          : <SingleVehicleDetails frame={frame} frames={frames} index={index} />}
      </>}
    </section>
  );
}
