import React, { useEffect, useRef, useState } from "react";

export function RivalPanel({ onReplay, request }) {
  const [episode, setEpisode] = useState(null);
  const [rival, setRival] = useState("blocker");
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const activeRequest = useRef(null);
  const last = episode ? episode.frames.length - 1 : 0;
  const frame = episode?.frames[index];

  useEffect(() => () => activeRequest.current?.abort(), []);
  useEffect(() => { onReplay(frame); }, [frame, onReplay]);

  useEffect(() => {
    if (!playing || index >= last) return;
    const timer = setTimeout(() => setIndex(index + 1), 500 / speed);
    return () => clearTimeout(timer);
  }, [index, last, playing, speed]);

  async function loadEpisode() {
    const controller = new AbortController();
    activeRequest.current = controller;
    setLoading(true);
    setPlaying(false);
    setError("");
    try {
      const result = await request("/sim/run", { rival, seed: 0, maxSteps: 60 }, controller.signal);
      if (controller.signal.aborted) return;
      setEpisode(result);
      setIndex(0);
    } catch (problem) {
      if (!controller.signal.aborted) setError(problem.message);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  const running = playing && index < last;
  const slips = episode?.frames.slice(0, index + 1).filter((item) => item.slipped).length;
  const thefts = episode?.frames.slice(0, index + 1).filter((item) => item.theft).length;

  return (
    <section className="panel riskPanel">
      <h3>Single-vehicle rival replay</h3>
      <label className="riskField">
        Rival policy
        <select value={rival} disabled={loading} onChange={(event) => setRival(event.target.value)}>
          <option value="blocker">Blocker</option>
          <option value="passive">Passive</option>
        </select>
      </label>
      <button type="button" disabled={loading} onClick={loadEpisode}>
        {loading ? "Simulating…" : "Run 60-turn preview"}
      </button>
      {error && <p role="alert">{error}</p>}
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
        <label className="riskField">Turn {frame.step} of {last}
          <input type="range" min="0" max={last} value={index} onChange={(event) => {
            setPlaying(false);
            setIndex(Number(event.target.value));
          }} />
        </label>
        <dl className="replayStats">
          <div><dt>Cost</dt><dd>{frame.cost}</dd></div>
          <div><dt>Slips</dt><dd>{slips}</dd></div>
          <div><dt>Thefts</dt><dd>{thefts}</dd></div>
        </dl>
        <p>{[frame.action, frame.slipped && "Slip", frame.theft && "Theft", frame.done && frame.outcome]
          .filter(Boolean).join(" · ") || "Ready to play."}</p>
      </>}
    </section>
  );
}
