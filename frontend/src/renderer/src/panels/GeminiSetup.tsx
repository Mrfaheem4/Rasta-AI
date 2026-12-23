import { type FormEvent, useEffect, useRef, useState } from "react";
import type { GeminiModel, GeminiResult } from "../../../shared/Bridge";
import { Notice } from "../Ui";

const studioUrl = "https://aistudio.google.com/apikey";

function savedText(status: GeminiResult): string {
  return status.storage === "encrypted"
    ? "Key saved, encrypted on this computer."
    : "Key kept for this session only. This computer has no keyring to encrypt it, so enter it again next time.";
}

export function GeminiSetup({ status, onStatus, onClose }: {
  status: GeminiResult;
  onStatus: (status: GeminiResult) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [key, setKey] = useState("");
  const [model, setModel] = useState(status.model ?? "");
  const [models, setModels] = useState<GeminiModel[]>([]);
  const [busy, setBusy] = useState<"" | "loading" | "testing" | "removing">("");
  const [problem, setProblem] = useState("");
  const [tested, setTested] = useState(false);

  useEffect(() => { dialog.current?.showModal(); }, []);

  useEffect(() => {
    if (!status.keySaved) return;
    let open = true;
    setBusy("loading");
    void window.rasta.geminiStatus(true).then((result) => {
      if (!open) return;
      setModels(result.models);
      setProblem(result.ok ? "" : result.reason ?? "");
      setBusy("");
    });
    return () => { open = false; };
    // Only when the window opens: a test returns its own model list.
  }, []);

  function show(result: GeminiResult) {
    onStatus(result);
    setProblem(result.reason ?? "");
    setBusy("");
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy("testing");
    setProblem("");
    setTested(false);
    const result = await window.rasta.geminiSetup({ ...(key.trim() ? { key } : {}), ...(model ? { model } : {}) });
    if (result.models.length > 0) setModels(result.models);
    if (result.ok) {
      setKey("");
      setModel(result.model ?? "");
      setTested(true);
    }
    show(result);
  }

  async function remove() {
    setBusy("removing");
    const result = await window.rasta.geminiRemove();
    setKey("");
    setModel("");
    setModels([]);
    setTested(false);
    show(result);
  }

  // The chosen model stays in the list even when Google's list could not be loaded.
  const choices = model && !models.some((item) => item.id === model) ? [{ id: model, label: model }, ...models] : models;

  return (
    <dialog ref={dialog} className="setupDialog" aria-labelledby="geminiSetupTitle" onClose={onClose}>
      <form onSubmit={(event) => void save(event)}>
        <h2 id="geminiSetupTitle">Set up Gemini</h2>
        <p className="body">In Gemini mode, your request and the tool results are sent to Google. On the free tier Google may use them to improve its products.</p>
        <label className="field"><span>API key</span>
          <input className="select" type="password" value={key} autoComplete="off" spellCheck={false} maxLength={300}
            required={!status.keySaved} disabled={busy === "testing"} placeholder={status.keySaved ? "Key saved. Enter a new one to replace it" : "Paste your key"}
            onChange={(event) => setKey(event.target.value)} />
        </label>
        <p className="hint"><a href={studioUrl} target="_blank" rel="noreferrer">Get a key in Google AI Studio</a></p>
        <label className="field"><span>Model</span>
          <select className="select" value={model} disabled={choices.length === 0 || busy !== ""} onChange={(event) => { setModel(event.target.value); setTested(false); }}>
            {model === "" && <option value="">{busy === "loading" ? "Loading models…" : choices.length ? "Default fast model" : "Listed after the key is tested"}</option>}
            {choices.map((item) => <option key={item.id} value={item.id}>{item.label === item.id ? item.id : item.label + " (" + item.id + ")"}</option>)}
          </select>
        </label>
        {problem && <Notice tone="error">{problem}</Notice>}
        {status.notice && <Notice tone="warn">{status.notice}</Notice>}
        {status.keySaved && !problem && (
          <Notice tone={status.storage === "encrypted" ? "ok" : "warn"}>{(tested ? "Test passed. " : "") + savedText(status)}</Notice>
        )}
        <div className="buttonRow">
          <button type="submit" className="button primary" disabled={busy !== ""}>{busy === "testing" ? "Testing…" : "Test and save"}</button>
          <button type="button" className="button" disabled={busy !== "" || !status.keySaved} onClick={() => void remove()}>Remove key</button>
          <button type="button" className="button" onClick={() => dialog.current?.close()}>Close</button>
        </div>
      </form>
    </dialog>
  );
}
