import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { app, safeStorage } from "electron";
import type { GeminiModel, GeminiResult, GeminiSetup } from "../shared/Bridge";

const setupTimeoutMs = 100_000;
const localTimeoutMs = 5_000;
const oldBackend = "The running backend is older than this app and has no Gemini support. Stop it, then restart the app.";
const noBackend = "The backend is not reachable.";

interface BackendReply {
  ok?: boolean;
  model?: string | null;
  models?: GeminiModel[];
  reason?: string;
}

/**
 * Holds the Gemini API key for the app. The key is encrypted on disk with the system keyring when there is one,
 * and is otherwise kept in memory until the app closes. It goes to the local backend and never back to the renderer.
 */
export class GeminiKey {
  private key: string | null = null;
  private model: string | null = null;
  private encrypted = false;
  private notice: string | null = null;

  constructor(private readonly baseUrl: string) {}

  get hasKey(): boolean {
    return this.key !== null;
  }

  private get file(): string {
    return join(app.getPath("userData"), "gemini.json");
  }

  /** Read the saved key. Call once after the app is ready. */
  async load(): Promise<void> {
    let text: string;
    try {
      text = await readFile(this.file, "utf8");
    } catch {
      return; // nothing saved yet
    }
    try {
      if (!(await canEncrypt())) throw new Error("no keyring");
      const saved = JSON.parse(text) as { key: string; model: string | null };
      this.key = (await safeStorage.decryptStringAsync(Buffer.from(saved.key, "base64"))).result;
      this.model = saved.model;
      this.encrypted = true;
    } catch {
      this.key = null;
      this.notice = "The saved key could not be unlocked on this machine. Enter it again.";
    }
  }

  /** Give the backend the current key, or make it forget an old one. Returns a problem to show, or null. */
  async sync(): Promise<string | null> {
    const reply = this.key
      ? await this.call("POST", "/gemini/load", { key: this.key, model: this.model })
      : await this.call("POST", "/gemini/forget", {});
    return typeof reply === "string" ? reply : reply.ok === false ? reply.reason ?? noBackend : null;
  }

  async status(withModels: boolean): Promise<GeminiResult> {
    if (!withModels || !this.key) return this.result(true, null);
    const problem = await this.sync();
    if (problem) return this.result(false, problem);
    return this.fromReply(await this.call("GET", "/gemini/models"));
  }

  /** Test a new key, or the saved one with another model, and keep it only if Google accepts it. */
  async setup(request: GeminiSetup): Promise<GeminiResult> {
    const key = request.key?.trim() || this.key;
    if (!key) return this.result(false, "Enter an API key first.");
    const reply = await this.call("POST", "/gemini/setup", { key, model: request.model ?? null }, setupTimeoutMs);
    if (typeof reply !== "string" && reply.ok) {
      this.key = key;
      this.model = reply.model ?? null;
      this.notice = null;
      await this.store();
    }
    return this.fromReply(reply);
  }

  async remove(): Promise<GeminiResult> {
    this.key = null;
    this.model = null;
    this.encrypted = false;
    this.notice = null;
    try {
      await rm(this.file, { force: true });
    } catch {
      return this.result(false, "The saved key file could not be deleted: " + this.file);
    }
    return this.result(true, await this.sync());
  }

  /** For a backend that keeps running after the app closes. */
  async forget(): Promise<void> {
    await this.call("POST", "/gemini/forget", {}, 1500);
  }

  private async store(): Promise<void> {
    this.encrypted = false;
    try {
      if (await canEncrypt()) {
        const key = (await safeStorage.encryptStringAsync(this.key ?? "")).toString("base64");
        await mkdir(dirname(this.file), { recursive: true });
        await writeFile(this.file + ".new", JSON.stringify({ key, model: this.model }), { mode: 0o600 });
        await rename(this.file + ".new", this.file);
        this.encrypted = true;
        return;
      }
    } catch {
      this.notice = "The key could not be written to disk.";
    }
    await rm(this.file, { force: true }).catch(() => undefined);
  }

  private fromReply(reply: BackendReply | string): GeminiResult {
    if (typeof reply === "string") return this.result(false, reply);
    return this.result(reply.ok === true, reply.reason ?? null, reply.models ?? []);
  }

  private result(ok: boolean, reason: string | null, models: GeminiModel[] = []): GeminiResult {
    const storage = !this.key ? null : this.encrypted ? "encrypted" : "session";
    return { ok, reason, models, keySaved: this.key !== null, storage, model: this.model, notice: this.notice };
  }

  /** The backend's reply, or a message that is safe to show. */
  private async call(method: "GET" | "POST", path: string, body?: unknown, timeout = setupTimeoutMs): Promise<BackendReply | string> {
    const limit = path === "/gemini/load" ? localTimeoutMs : timeout;
    try {
      const response = await fetch(this.baseUrl + path, {
        method,
        signal: AbortSignal.timeout(limit),
        ...(method === "POST" ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
      });
      if (response.status === 404) return oldBackend;
      if (!response.ok) return "The backend refused the Gemini request (HTTP " + response.status + ").";
      return (await response.json()) as BackendReply;
    } catch {
      return noBackend;
    }
  }
}

/** Linux without a keyring falls back to "basic_text", which is a fixed password and protects nothing. */
async function canEncrypt(): Promise<boolean> {
  if (process.platform === "linux" && safeStorage.getSelectedStorageBackend() === "basic_text") return false;
  return safeStorage.isAsyncEncryptionAvailable();
}
