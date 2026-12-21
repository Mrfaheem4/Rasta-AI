import React, { useEffect, useState } from "react";

function Turn({ entry, busy, confirm, onPlan, onSchedule }) {
  const { response } = entry;
  const toolName = response.toolCall?.tool;
  const ok = response.validation.ok;

  return (
    <article className="dispatchTurn">
      <div className="dispatchPrompt">{entry.text}</div>
      <div className="dispatchTurnHead">
        {toolName && <span className="monoTag">{toolName}</span>}
        {ok !== null && (
          <span className={"statusTag " + (ok ? "ok" : "bad")}>
            {ok ? "Accepted" : "Rejected"}
          </span>
        )}
      </div>

      {response.validation.reason && <p className="muted">{response.validation.reason}</p>}

      {response.needsConfirm && (
        <div className="confirmBox">
          <span className="muted">Repair action ready — confirmation required before applying.</span>
          <button type="button" className="primary" disabled={busy} onClick={() => confirm(entry)}>
            Confirm repair proposal
          </button>
        </div>
      )}

      {response.result && (
        <div className="routeChoices">
          {response.result.path && (
            <button type="button" className="primary" onClick={() => onPlan(response.result)}>Draw route</button>
          )}
          {toolName === "reschedule" && response.result.status === "proposed" && (
            <button type="button" className="primary" onClick={() => onSchedule(response.result)}>View schedule proposal</button>
          )}
        </div>
      )}

      {response.toolCall && (
        <details>
          <summary>Inspect tool call</summary>
          <pre>{JSON.stringify(response.toolCall, null, 2)}</pre>
        </details>
      )}

      {response.result && (
        <details>
          <summary>Tool result</summary>
          <pre>{JSON.stringify(response.result, (key, value) => key === "path" ? undefined : value, 2)}</pre>
        </details>
      )}
    </article>
  );
}

export function DispatcherPanel({ request, onPlan, onSchedule }) {
  const [text, setText] = useState("");
  const [direct, setDirect] = useState(true);
  const [action, setAction] = useState('{"tool":"plan_route","args":{}}');
  const [samples, setSamples] = useState([]);
  const [history, setHistory] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    request("/dispatch/options", undefined, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setSamples(data.samples); })
      .catch((problem) => { if (!controller.signal.aborted) setError(problem.message); });
    return () => controller.abort();
  }, [request]);

  async function send(event) {
    event.preventDefault();
    setError("");
    const body = { text: text.trim() };
    if (direct) {
      try {
        body.directAction = JSON.parse(action);
        if (!body.directAction || Array.isArray(body.directAction) || typeof body.directAction !== "object") {
          throw new Error("object required");
        }
      } catch {
        setError("Enter a JSON object with tool and args.");
        return;
      }
      if (!body.text) body.text = "Run " + (body.directAction.tool ?? "direct tool");
    }
    setBusy(true);
    try {
      const response = await request("/dispatch", body);
      setHistory((previous) => [{ id: previous.length, text: body.text, response }, ...previous]);
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  async function confirm(entry) {
    setBusy(true);
    setError("");
    try {
      const response = await request("/dispatch/confirm", { token: entry.response.token });
      setHistory((previous) => previous.map((turn) => turn.id === entry.id ? { ...turn, response } : turn));
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel riskPanel">
      <h3>Dispatcher</h3>
      <form className="dispatchForm" onSubmit={send}>
        <div className="routeChoices" role="group" aria-label="Dispatcher mode">
          <button type="button" aria-pressed={direct} disabled={busy} onClick={() => setDirect(true)}>Direct tools</button>
          <button type="button" aria-pressed={!direct} disabled={busy} onClick={() => setDirect(false)}>Local model</button>
        </div>

        <label className="riskField">
          Request
          <textarea value={text} required={!direct} maxLength={4000} placeholder="Ask the dispatcher to plan, simulate, or repair…"
            onChange={(event) => setText(event.target.value)} rows={2} />
        </label>

        {direct && (
          <label className="riskField">
            Tool action JSON
            <textarea className="code" value={action} required onChange={(event) => setAction(event.target.value)} rows={8} />
          </label>
        )}

        <button type="submit" className="primary" disabled={busy}>{busy ? "Running…" : "Send request"}</button>
      </form>

      {samples.length > 0 && (
        <>
          <h4 className="replayHeading">Quick requests</h4>
          <div className="sampleStrip" role="group" aria-label="Sample requests">
            {samples.map((sample) => (
              <button key={sample.id} type="button" disabled={busy} onClick={() => {
                setText(sample.text);
                setAction(JSON.stringify(sample.action, null, 2));
              }}>{sample.text}</button>
            ))}
          </div>
        </>
      )}

      {error && <p role="alert">{error}</p>}

      <div className="dispatchThread" aria-label="Dispatch history" aria-live="polite">
        {history.map((entry) => (
          <Turn key={entry.id} entry={entry} busy={busy} confirm={confirm} onPlan={onPlan} onSchedule={onSchedule} />
        ))}
      </div>
    </section>
  );
}
