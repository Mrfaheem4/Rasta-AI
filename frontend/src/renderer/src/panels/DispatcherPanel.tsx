import { type FormEvent, useEffect, useState } from "react";
import { api, errorMessage, isAbort, isRescheduleProposal, isRouteResult } from "../api/Client";
import type { Cell, DispatchEnvelope, DispatchSample, RescheduleProposal, ToolAction } from "../api/Types";
import { CardHead, Concept, MetaLine, Notice } from "../Ui";

interface HistoryEntry {
  id: number;
  text: string;
  response: DispatchEnvelope;
}

export interface DrawnRoute {
  path: Cell[];
  cost?: number | undefined;
  nodesExpanded?: number | undefined;
}

const statusTone: Record<DispatchEnvelope["status"], ["ok" | "bad" | "warn" | "info", string]> = {
  completed: ["ok", "Accepted"],
  answered: ["ok", "Answered"],
  pending: ["warn", "Needs approval"],
  rejected: ["bad", "Rejected"],
  toolError: ["bad", "Tool error"],
  modelUnavailable: ["warn", "Model unavailable"],
  expired: ["warn", "Expired"],
};

function Turn({ entry, busy, confirm, onRoute, onSchedule }: {
  entry: HistoryEntry;
  busy: boolean;
  confirm: (entry: HistoryEntry) => void;
  onRoute: (route: DrawnRoute) => void;
  onSchedule: (proposal: RescheduleProposal) => void;
}) {
  const { response } = entry;
  const [tone, label] = statusTone[response.status];
  const result = response.result;
  return (
    <article className="turn">
      <div className="turnHead">
        <p>{entry.text}</p>
        <span className="badge" data-tone={tone}>{label}</span>
      </div>
      {response.toolCall && (
        <details>
          <summary>Inspect tool call ({response.toolCall.tool})</summary>
          <pre className="code">{JSON.stringify(response.toolCall, null, 2)}</pre>
        </details>
      )}
      {response.validation.reason && <p className="body">{response.validation.reason}</p>}
      {response.needsConfirm && (
        <button type="button" className="button primary" disabled={busy} onClick={() => confirm(entry)}>Confirm repair proposal</button>
      )}
      {result && <>
        <details>
          <summary>Tool result</summary>
          <pre className="code">{JSON.stringify(result, (key, value: unknown) => (key === "path" || key === "parcels" ? undefined : value), 2)}</pre>
        </details>
        <div className="buttonRow">
          {isRouteResult(result) && (
            <button type="button" className="button" onClick={() => onRoute({
              path: result.path,
              cost: typeof result.cost === "number" ? result.cost : undefined,
              nodesExpanded: typeof result.nodesExpanded === "number" ? result.nodesExpanded : undefined,
            })}>Draw route on map</button>
          )}
          {response.toolCall?.tool === "reschedule" && isRescheduleProposal(result) && (
            <button type="button" className="button" onClick={() => onSchedule(result)}>Open schedule proposal</button>
          )}
        </div>
      </>}
    </article>
  );
}

export function DispatcherPanel({ onRoute, onSchedule }: {
  onRoute: (route: DrawnRoute) => void;
  onSchedule: (proposal: RescheduleProposal) => void;
}) {
  const [text, setText] = useState("");
  const [direct, setDirect] = useState(true);
  const [action, setAction] = useState('{"tool":"plan_route","args":{}}');
  const [samples, setSamples] = useState<DispatchSample[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    api.dispatchOptions(controller.signal)
      .then((data) => setSamples(data.samples))
      .catch((problem: unknown) => { if (!isAbort(problem)) setError(errorMessage(problem)); });
    return () => controller.abort();
  }, []);

  async function send(event: FormEvent) {
    event.preventDefault();
    setError("");
    let body: { text: string; directAction?: ToolAction } = { text: text.trim() };
    if (direct) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(action);
      } catch {
        parsed = null;
      }
      if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") {
        setError("Enter a JSON object with tool and args.");
        return;
      }
      const directAction = parsed as ToolAction;
      body = { text: body.text || "Run " + (directAction.tool ?? "direct tool"), directAction };
    }
    setBusy(true);
    try {
      const response = await api.dispatch(body);
      setHistory((previous) => [{ id: previous.length, text: body.text, response }, ...previous]);
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  async function confirm(entry: HistoryEntry) {
    if (!entry.response.token) return;
    setBusy(true);
    setError("");
    try {
      const response = await api.confirm({ token: entry.response.token });
      setHistory((previous) => previous.map((turn) => (turn.id === entry.id ? { ...turn, response } : turn)));
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <CardHead title="Dispatcher">
      <MetaLine items={[direct ? "Direct tools" : "Local model", history.length + " requests"]} />
    </CardHead>
    <Concept>The language model proposes a tool call. Our code checks it before anything runs, and a person confirms schedule changes.</Concept>

    <div className="section">
      <div className="sectionTitle"><h3>Sample requests</h3><span>fills form</span></div>
      <div className="samples">
        {samples.map((sample) => (
          <button key={sample.id} type="button" className="sampleButton" disabled={busy} onClick={() => {
            setText(sample.text);
            setAction(JSON.stringify(sample.action, null, 2));
          }}>{sample.text}</button>
        ))}
      </div>
    </div>

    <hr className="divider" />
    <form className="section" onSubmit={(event) => void send(event)}>
      <div className="segmented" role="group" aria-label="Dispatcher mode">
        <button type="button" className="pill" aria-pressed={direct} disabled={busy} onClick={() => setDirect(true)}>Direct tools</button>
        <button type="button" className="pill" aria-pressed={!direct} disabled={busy} onClick={() => setDirect(false)}>Local model</button>
      </div>
      <label className="field"><span>Request</span>
        <textarea className="textarea" value={text} required={!direct} maxLength={4000} rows={2}
          placeholder="Ask the dispatcher, e.g. “V4 breaks down at slot 7. Repair the plan.”" onChange={(event) => setText(event.target.value)} />
      </label>
      {direct && <label className="field"><span>Tool action JSON</span>
        <textarea className="textarea code" value={action} required rows={7} spellCheck={false} onChange={(event) => setAction(event.target.value)} />
      </label>}
      {!direct && <p className="hint">Local model mode needs the Qwen 2B weights on this machine. Without them the backend answers that the model is unavailable.</p>}
      <button type="submit" className="button primary" disabled={busy}>{busy ? "Running…" : "Send request"}</button>
    </form>
    {error && <Notice tone="error">{error}</Notice>}

    {history.length > 0 && <div className="history" aria-label="Dispatch history" aria-live="polite">
      {history.map((entry) => <Turn key={entry.id} entry={entry} busy={busy} confirm={(item) => void confirm(item)} onRoute={onRoute} onSchedule={onSchedule} />)}
    </div>}
  </>;
}
