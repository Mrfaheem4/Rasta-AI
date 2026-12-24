import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import type { BackendInfo } from "../shared/Bridge";

const isWindows = process.platform === "win32";
const startupTimeoutMs = 90_000;
const pollIntervalMs = 300;
const maxLogLines = 60;

export class BackendError extends Error {
  constructor(message: string, readonly log: string[] = []) {
    super(message);
  }
}

/** Starts or reuses the FastAPI backend and stops it again on quit. */
export class Backend {
  readonly port = Number(process.env.RASTA_API_PORT ?? 8000);
  readonly baseUrl = "http://127.0.0.1:" + this.port;
  private child: ChildProcess | null = null;
  private log: string[] = [];
  private info: BackendInfo | null = null;

  constructor(private readonly appPath: string, private readonly packaged: boolean) {}

  get details(): BackendInfo | null {
    return this.info;
  }

  async start(onStatus: (message: string) => void): Promise<BackendInfo> {
    onStatus("Looking for a running backend on port " + this.port + "…");
    const existing = await this.probe();
    if (existing === "ours") {
      this.info = { baseUrl: this.baseUrl, origin: "reused", python: null };
      return this.info;
    }
    if (existing === "foreign") {
      throw new BackendError("Port " + this.port + " is used by another program. Stop it or set RASTA_API_PORT.");
    }

    const repo = this.findRepo();
    if (!repo) {
      throw new BackendError("Could not find the Rasta-AI repository (api/Server.py). Set RASTA_REPO to its folder.");
    }
    const python = this.findPython(repo);
    onStatus("Starting the Python backend…");
    this.spawn(python, repo);
    await this.waitForHealth(onStatus);
    this.info = { baseUrl: this.baseUrl, origin: "spawned", python };
    return this.info;
  }

  stop(): void {
    const child = this.child;
    this.child = null;
    if (!child || child.exitCode !== null || child.pid === undefined) return;
    if (isWindows) {
      spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
      return;
    }
    child.kill("SIGTERM");
    const timer = setTimeout(() => child.kill("SIGKILL"), 3000);
    timer.unref();
    child.once("exit", () => clearTimeout(timer));
  }

  private async probe(): Promise<"ours" | "foreign" | "none"> {
    try {
      const response = await fetch(this.baseUrl + "/health", { signal: AbortSignal.timeout(1500) });
      if (!response.ok) return "foreign";
      const body: unknown = await response.json().catch(() => null);
      const isOurs = typeof body === "object" && body !== null && "stamp" in body && typeof body.stamp === "string";
      return isOurs ? "ours" : "foreign";
    } catch {
      return "none";
    }
  }

  private findRepo(): string | null {
    const starts = [process.env.RASTA_REPO, this.packaged ? undefined : resolve(this.appPath, "..")];
    if (this.packaged) starts.push(dirname(process.env.APPIMAGE ?? process.execPath));
    for (const start of starts) {
      if (!start) continue;
      let directory = resolve(start);
      for (let depth = 0; depth < 5; depth += 1) {
        if (existsSync(join(directory, "api", "Server.py"))) return directory;
        const parent = dirname(directory);
        if (parent === directory) break;
        directory = parent;
      }
    }
    return null;
  }

  private findPython(repo: string): string {
    if (process.env.RASTA_PYTHON) return process.env.RASTA_PYTHON;
    const candidates: string[] = [];
    const seen = new Set<string>();
    const add = (candidate: string) => {
      const key = isWindows ? candidate.toLowerCase() : candidate;
      if (!seen.has(key) && existsSync(candidate)) {
        seen.add(key);
        candidates.push(candidate);
      }
    };

    const venv = isWindows ? join(repo, ".venv", "Scripts", "python.exe") : join(repo, ".venv", "bin", "python");
    add(venv);

    const names = isWindows ? ["python.exe", "python3.exe"] : ["python3", "python"];
    for (const folder of (process.env.PATH ?? "").split(delimiter)) {
      if (!folder) continue;
      for (const name of names) add(join(folder, name));
    }

    if (isWindows && process.env.LOCALAPPDATA) {
      const base = join(process.env.LOCALAPPDATA, "Programs", "Python");
      if (existsSync(base)) {
        try {
          const dirs = readdirSync(base).filter((d) => /^Python\d+$/i.test(d)).sort().reverse();
          for (const dir of dirs) add(join(base, dir, "python.exe"));
        } catch {
          // ignore unreadable directory
        }
      }
    }

    for (const candidate of candidates) {
      const check = spawnSync(candidate, ["-c", "import uvicorn, fastapi, pgmpy, numpy"], { timeout: 8000, windowsHide: true });
      if (check.status === 0) return candidate;
    }
    return candidates[0] ?? "python";
  }

  private spawn(python: string, repo: string): void {
    this.log = [];
    const child = spawn(python, ["-m", "uvicorn", "api.Server:app", "--host", "127.0.0.1", "--port", String(this.port)], {
      cwd: repo,
      env: { ...process.env, PYTHONUNBUFFERED: "1" },
      windowsHide: true,
    });
    const record = (chunk: Buffer) => {
      for (const line of chunk.toString().split(/\r?\n/)) {
        if (!line.trim()) continue;
        this.log.push(line);
        console.log("[backend] " + line);
      }
      this.log.splice(0, Math.max(0, this.log.length - maxLogLines));
    };
    child.stdout?.on("data", record);
    child.stderr?.on("data", record);
    child.on("error", (error) => this.log.push("Could not start " + python + ": " + error.message));
    this.child = child;
  }

  private async waitForHealth(onStatus: (message: string) => void): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < startupTimeoutMs) {
      const child = this.child;
      if (!child || child.exitCode !== null || child.signalCode !== null || child.pid === undefined) {
        throw new BackendError("The Python backend stopped while starting.", this.log);
      }
      if ((await this.probe()) === "ours") return;
      const seconds = Math.round((Date.now() - started) / 1000);
      onStatus("Waiting for the backend to answer… " + seconds + " s");
      await new Promise((done) => setTimeout(done, pollIntervalMs));
    }
    this.stop();
    throw new BackendError("The backend did not answer within " + startupTimeoutMs / 1000 + " s.", this.log);
  }
}
