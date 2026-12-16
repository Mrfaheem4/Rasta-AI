import React, { useEffect, useState } from "react";

function Turn({ entry, busy, confirm, onPlan, onSchedule }) {
  const { response } = entry;
  return (
    <article className="dispatchTurn">
      <p><strong>Request</strong> {entry.text}</p>
      {response.toolCall && <pre>{JSON.stringify(response.toolCall, null, 2)}</pre>}
      {response.validation.ok !== null && (
        <p className={response.validation.ok ? "validationAccepted" : "validationRejected"}>
          {response.validation.ok ? "Accepted" : "Rejected"}
        </p>
      )}
      {response.validation.reason && <p>{response.validation.reason}</p>}
      {response.needsConfirm && <button type="button" disabled={busy} onClick={() => confirm(entry)}>
        Confirm repair proposal
      </button>}
      {response.result && <>
        <details><summary>Tool result</summary>
          <pre>{JSON.stringify(response.result, (key, value) => key === "path" ? undefined : value, 2)}</pre>
        </details>
        {response.result.path && <button type="button" onClick={() => onPlan(response.result)}>Draw route</button>}
        {response.toolCall?.tool === "reschedule" && response.result.status === "proposed" &&
          <button type="button" onClick={() => onSchedule(response.result)}>View schedule proposal</button>}
      </>}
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
      <div className="routeChoices" role="group" aria-label="Sample requests">
        {samples.map((sample) => <button key={sample.id} type="button" disabled={busy} onClick={() => {
          setText(sample.text);
          setAction(JSON.stringify(sample.action, null, 2));
        }}>{sample.text}</button>)}
      </div>
      <form className="dispatchForm" onSubmit={send}>
        <label className="riskField">Mode
          <select value={direct ? "direct" : "model"} disabled={busy}
            onChange={(event) => setDirect(event.target.value === "direct")}>
            <option value="direct">Direct tools</option>
            <option value="model">Local model</option>
          </select>
        </label>
        <label className="riskField">Request
          <textarea value={text} required={!direct} maxLength={4000}
            onChange={(event) => setText(event.target.value)} rows={2} />
        </label>
        {direct && <label className="riskField">Tool action JSON
          <textarea value={action} required onChange={(event) => setAction(event.target.value)} rows={4} />
        </label>}
        <button type="submit" disabled={busy}>{busy ? "Running…" : "Send request"}</button>
      </form>
      {error && <p role="alert">{error}</p>}
      <div aria-label="Dispatch history" aria-live="polite">
        {history.map((entry) => <Turn key={entry.id} entry={entry} busy={busy} confirm={confirm}
          onPlan={onPlan} onSchedule={onSchedule} />)}
      </div>
    </section>
  );
}
