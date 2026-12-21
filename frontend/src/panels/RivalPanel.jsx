import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, RotateCcw, SkipForward } from "lucide-react";

const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 1 });
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

function popcount(mask) {
  let n = mask || 0, c = 0;
  while (n) { c += n & 1; n >>= 1; }
  return c;
}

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
  return (
    <>
      <h4 className="replayHeading">Day scoreboard</h4>
      <dl className="replayStats">
        <div><dt>On time</dt><dd>{percent.format(metrics.onTimeRate)}</dd></div>
        <div><dt>Delivered</dt><dd>{metrics.delivered}/{metrics.parcels}</dd></div>
        <div><dt>Cost</dt><dd>{number.format(metrics.totalCost)}</dd></div>
        <div><dt>Thefts</dt><dd>{metrics.thefts}</dd></div>
        <div><dt>Blocks</dt><dd>{metrics.rivalBlocks}</dd></div>
        <div><dt>Replans</dt><dd>{metrics.replans}</dd></div>
        {metrics.deferred > 0 && <div><dt>Deferred</dt><dd>{metrics.deferred}</dd></div>}
      </dl>
      <h4 className="replayHeading">Event feed</h4>
      {frame.events.length > 0 ? (
        <ul className="fleetEvents">
          {frame.events.map((event, index) => (
            <li key={index} data-kind={event.type}>{fleetEventLabel(event)}</li>
          ))}
        </ul>
      ) : (
        <p className="muted">No events on this frame.</p>
      )}
    </>
  );
}

function SingleVehicleDetails({ frame, frames, index }) {
  const played = frames.slice(0, index + 1);
  const outcomeClass = frame.outcome === "win" ? "ok" : frame.outcome === "draw" ? "warn" : "bad";
  return (
    <>
      <div className="statusRow">
        <span className="muted">Agent mode</span>
        <span className="monoTag">{frame.mode ?? "plan"}</span>
      </div>
      {frame.done && frame.outcome && (
        <div className="statusRow">
          <span>Outcome</span>
          <span className={"statusTag " + outcomeClass}>{frame.outcome}</span>
        </div>
      )}
      <dl className="replayStats">
        <div><dt>Cost</dt><dd>{frame.cost}</dd></div>
        <div><dt>Slips</dt><dd>{played.filter((item) => item.slipped).length}</dd></div>
        <div><dt>Thefts</dt><dd>{played.filter((item) => item.theft).length}</dd></div>
      </dl>
      <p className="muted">
        {[frame.action && "Move: " + frame.action, frame.slipped && "Slipped", frame.theft && "Theft!", frame.done && frame.outcome]
          .filter(Boolean).join(" · ") || "Ready to play."}
      </p>
    </>
  );
}

export function RivalPanel({ active = true, instance, onReplay, request }) {
  const [episode, setEpisode] = useState(null);
  const [source, setSource] = useState("fleet");
  const [disrupted, setDisrupted] = useState(false);
  const [scheduler, setScheduler] = useState("roundRobin");
  const [rival, setRival] = useState("blocker");
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [loading, setLoading] = useState(false);
  const [elapsed, setElapsed] = useState(0);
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
    ? "Slot " + frame.slot + " · Turn " + frame.turn + " · Frame " + (index + 1) + "/" + frames.length
    : "Turn " + (frame?.step ?? 0) + " of " + last;

  // Derive active planned path for single-vehicle frames
  const plannedPath = useMemo(() => {
    if (fleet || !frame) return null;
    for (let i = index; i >= 0; i--) {
      if (frames[i]?.plannedPath) return frames[i].plannedPath;
    }
    return null;
  }, [fleet, frame, frames, index]);

  const restart = useCallback(() => {
    setIndex(0);
    setPlaying(true);
  }, []);

  // Build HUD & Match End metadata for MapStage
  const meta = useMemo(() => {
    if (!frame) return null;
    if (fleet) {
      const m = episode.metrics;
      const hud = [
        { label: "Slot", value: "S" + frame.slot },
        { label: "Turn", value: frame.turn },
        { label: "Delivered", value: m.delivered + "/" + m.parcels, tone: "ok" },
        { label: "Thefts", value: m.thefts, tone: m.thefts > 0 ? "bad" : undefined },
      ];
      const matchEnd = index === last ? {
        title: "Day complete",
        tone: m.onTimeRate >= 0.5 ? "ok" : "warn",
        summary: percent.format(m.onTimeRate) + " on time · " + m.delivered + "/" + m.parcels + " delivered · " + m.thefts + " thefts",
      } : null;
      return { hud, matchEnd, plannedPath: null, onRestart: restart };
    }
    const delivered = popcount(frame.deliveredMask);
    const carried = popcount(frame.carriedMask);
    const slipRate = Math.min(instance.slipCap ?? 0.4, (instance.slipProbability ?? 0.25) + (instance.slipPerParcel ?? 0.03) * carried);
    const thefts = frames.slice(0, index + 1).filter((f) => f.theft).length;
    const hud = [
      { label: "Turn", value: frame.step + "/" + last },
      { label: "Stops", value: delivered + "/" + instance.stops.length, tone: delivered === instance.stops.length ? "ok" : undefined },
      { label: "Slip", value: Math.round(slipRate * 100) + "%", tone: slipRate >= 0.35 ? "warn" : undefined },
      { label: "Thefts", value: thefts, tone: thefts > 0 ? "bad" : undefined },
    ];
    const matchEnd = index === last && frame.done ? {
      title: frame.outcome === "win" ? "Victory" : frame.outcome === "draw" ? "Draw" : "Defeat",
      tone: frame.outcome === "win" ? "ok" : frame.outcome === "draw" ? "warn" : "bad",
      summary: "Cost " + frame.cost + " · " + delivered + "/" + instance.stops.length + " stops · " + thefts + " thefts",
    } : null;
    return { hud, matchEnd, plannedPath, onRestart: restart };
  }, [episode, fleet, frame, frames, index, instance, last, plannedPath, restart]);

  useEffect(() => () => activeRequest.current?.abort(), []);
  useEffect(() => { if (!active) setPlaying(false); }, [active]);
  useEffect(() => { onReplay(frame ? { frame, ...meta } : null); }, [frame, meta, onReplay]);

  useEffect(() => {
    if (!loading) { setElapsed(0); return; }
    const start = Date.now();
    const id = setInterval(() => setElapsed(((Date.now() - start) / 1000).toFixed(1)), 200);
    return () => clearInterval(id);
  }, [loading]);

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
      <h3>Match setup</h3>
      <label className="riskField">
        Replay source
        <select value={source} onChange={(event) => { resetReplay(); setSource(event.target.value); }}>
          <option value="fleet">Fleet day</option>
          <option value="single">Single vehicle</option>
        </select>
      </label>

      {fleet ? (
        <label className="riskField">
          Dispatch method
          <select value={scheduler} disabled={loading} onChange={(event) => { resetReplay(); setScheduler(event.target.value); }}>
            <option value="roundRobin">Round-robin baseline</option>
            <option value="csp">CSP schedule</option>
          </select>
        </label>
      ) : (
        <label className="riskField">
          Rival policy
          <select value={rival} disabled={loading} onChange={(event) => { resetReplay(); setRival(event.target.value); }}>
            <option value="blocker">Blocker</option>
            <option value="passive">Passive</option>
          </select>
        </label>
      )}

      {fleet && (
        <label className="riskField">
          Day scenario
          <select value={disrupted ? "disrupted" : "normal"} disabled={loading} onChange={(event) => {
            resetReplay();
            setDisrupted(event.target.value === "disrupted");
          }}>
            <option value="normal">Normal day</option>
            <option value="disrupted">Disrupted day</option>
          </select>
        </label>
      )}

      <button type="button" className="primary" disabled={loading} onClick={loadEpisode}>
        {loading ? "Simulating…" : fleet ? "Run fleet day" : "Run 60-turn preview"}
      </button>

      {loading && (
        <div className="simLoader" role="status">
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.78rem" }}>
            <span>Running simulation…</span>
            <strong>{elapsed}s</strong>
          </div>
          <div className="simBar" />
        </div>
      )}

      {error && <p role="alert">{error}</p>}
      {notice && <p role="status" className="hint">{notice}</p>}

      {frame && (
        <>
          <div className="transportBar" aria-label="Playback controls" role="group">
            <button type="button" className="primary" onClick={() => {
              if (index === last) setIndex(0);
              setPlaying(!running);
            }}>
              {running ? <Pause size={14} /> : index === last ? <RotateCcw size={14} /> : <Play size={14} />}
              {running ? "Pause" : index === last ? "Replay" : "Play"}
            </button>
            <button type="button" disabled={index === last} onClick={() => { setPlaying(false); setIndex(index + 1); }}>
              <SkipForward size={14} /> Step
            </button>
            <div className="routeChoices" role="group" aria-label="Playback speed" style={{ marginLeft: "auto" }}>
              {[1, 2, 4].map((rate) => (
                <button key={rate} type="button" aria-pressed={speed === rate} onClick={() => setSpeed(rate)}>
                  {rate}×
                </button>
              ))}
            </div>
          </div>

          <label className="riskField">
            <span>{positionLabel}</span>
            <input type="range" min="0" max={last} value={index} onChange={(event) => {
              setPlaying(false);
              setIndex(Number(event.target.value));
            }} />
          </label>

          {disruptionFrames.length > 0 && (
            <>
              <h4 className="replayHeading">Disruptions</h4>
              <nav className="disruptionList" aria-label="Disruption timeline">
                {disruptionFrames.map(({ frameIndex, slot, event }) => (
                  <button key={frameIndex} type="button" onClick={() => { setPlaying(false); setIndex(frameIndex); }}>
                    Slot {slot} · {fleetEventLabel(event)}
                  </button>
                ))}
              </nav>
            </>
          )}

          {fleet ? <FleetDetails frame={frame} metrics={episode.metrics} />
            : <SingleVehicleDetails frame={frame} frames={frames} index={index} />}
        </>
      )}
    </section>
  );
}
