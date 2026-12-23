"""llama.cpp backend: a quantised GGUF served by llama-server on this machine.

It answers the same interface as the transformers backend (messages in, one reply string out).
The server keeps the system prompt in its KV cache between requests, so only the new request is
processed. Weights and GGUF files stay outside the repository (see README, LLM section)."""

import atexit
import json
import os
import shutil
import socket
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path

from llm.Model import ModelUnavailableError, chooseThreads

ggufEnv = "RASTA_GGUF"
serverEnv = "RASTA_LLAMA_SERVER"
urlEnv = "RASTA_LLAMA_URL"
contextEnv = "RASTA_LLAMA_CTX"
stopStrings = ["\nObservation:"]
startedServers: list[subprocess.Popen] = []


def serverBinary() -> str | None:
    configured = os.environ.get(serverEnv)
    if configured:
        return configured if Path(configured).is_file() else None
    return shutil.which("llama-server")


def ggufPath() -> Path | None:
    configured = os.environ.get(ggufEnv)
    return Path(configured).expanduser().resolve() if configured else None


def llamaProblems() -> list[str]:
    """Explain why the llama.cpp backend cannot run, without starting anything."""
    if os.environ.get(urlEnv):
        return []
    problems = []
    if serverBinary() is None:
        problems.append(f"llama-server not found: build llama.cpp and set {serverEnv} (or put it on PATH)")
    path = ggufPath()
    if path is None or not path.is_file() or path.stat().st_size == 0:
        problems.append(f"no GGUF file: set {ggufEnv} to a quantised Qwen3.5-2B .gguf (see README)")
    return problems


def stopServers():
    """Stop every llama-server this process started, including one that is still loading.

    atexit is not enough: uvicorn ends itself with the signal it received, which skips atexit."""
    while startedServers:
        process = startedServers.pop()
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=2)
            except subprocess.TimeoutExpired:
                process.kill()


def freePort() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def requestJson(url: str, payload: dict | None = None, timeout: float = 600.0) -> dict:
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=timeout) as response:  # noqa: S310 (local http only)
        return json.loads(response.read().decode("utf-8"))


class LlamaBackend:
    """Deterministic generation (temperature 0) through a local llama-server process.

    Set RASTA_LLAMA_URL to use a server that is already running; otherwise one is started from
    RASTA_LLAMA_SERVER and RASTA_GGUF and stopped on exit. grammar is an optional GBNF string."""

    name = "llama"

    def __init__(self, maxNewTokens: int = 160, *, gguf: Path | None = None, grammar: str | None = None):
        self.maxNewTokens = maxNewTokens
        self.grammar = grammar
        self.process = None
        self.lastTimings = {"promptSeconds": 0.0, "decodeSeconds": 0.0}
        self.gguf = gguf if gguf is not None else ggufPath()
        self.source = self.gguf if self.gguf is not None else Path("llama-server")
        self.device = "cpu"
        self.threads = chooseThreads()
        configured = os.environ.get(urlEnv)
        if configured:
            self.url = configured.rstrip("/")
        else:
            problems = llamaProblems() if gguf is None else []
            if problems:
                raise ModelUnavailableError("llama backend unavailable: " + "; ".join(problems))
            self.start()
        self.waitUntilReady()

    def start(self):
        port = freePort()
        self.url = f"http://127.0.0.1:{port}"
        command = [
            serverBinary(),
            "-m", str(self.gguf),
            "--host", "127.0.0.1",
            "--port", str(port),
            "-c", os.environ.get(contextEnv, "16384"),
            "-t", str(self.threads),
            "--parallel", "1",
            "--no-webui",
        ]  # fmt: skip
        self.process = subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        startedServers.append(self.process)
        atexit.register(self.close)

    def waitUntilReady(self, timeout: float = 300.0):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if self.process is not None and self.process.poll() is not None:
                raise ModelUnavailableError("llama-server exited while loading the model")
            try:
                if requestJson(self.url + "/health", timeout=5).get("status") == "ok":
                    return
            except (urllib.error.URLError, OSError, ValueError):
                pass
            time.sleep(0.5)
        self.close()
        raise ModelUnavailableError("llama-server did not become ready in time")

    def close(self):
        if self.process is not None and self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                self.process.kill()
        self.process = None

    def resetCache(self):
        """The server cache is keyed by prompt text, so nothing to drop."""

    def generate(self, messages: list[dict]) -> str:
        """Stream the reply and stop as soon as one complete Action JSON object has arrived.

        The model otherwise goes on to invent an Observation or a Final answer, which the
        dispatcher ignores anyway; cutting it saves about two thirds of the decoding time."""
        payload = {
            "messages": messages,
            "temperature": 0,
            "seed": 0,
            "max_tokens": self.maxNewTokens,
            "stop": stopStrings,
            "cache_prompt": True,
            "stream": True,
            "chat_template_kwargs": {"enable_thinking": False},
        }
        if self.grammar:
            payload["grammar"] = self.grammar
        request = urllib.request.Request(
            self.url + "/v1/chat/completions",
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )
        text = ""
        start = time.perf_counter()
        firstText = None
        try:
            response = urllib.request.urlopen(request, timeout=600)  # noqa: S310 (local http only)
        except urllib.error.HTTPError as error:
            body = error.read().decode()
            if "exceed_context_size" in body:
                return ""  # the conversation outgrew the window: an empty reply is scored as a parse error
            raise RuntimeError(f"llama-server rejected the request: {body[:300]}") from error
        with response:
            for line in response:
                line = line.decode("utf-8").strip()
                if not line.startswith("data:") or line.endswith("[DONE]"):
                    continue
                choices = json.loads(line[5:]).get("choices") or [{}]
                piece = choices[0].get("delta", {}).get("content") or ""
                if piece and firstText is None:
                    firstText = time.perf_counter()
                text += piece
                if completeAction(text):
                    break
        end = time.perf_counter()
        first = firstText if firstText is not None else end
        self.lastTimings = {"promptSeconds": first - start, "decodeSeconds": end - first}
        return text.rsplit("</think>", 1)[-1].strip()


def completeAction(text: str) -> bool:
    """True once the text holds `Action:` followed by a complete JSON object."""
    head, found, rest = text.partition("Action:")
    brace = rest.find("{")
    if not found or brace < 0:
        return False
    try:
        json.JSONDecoder().raw_decode(rest[brace:])
    except json.JSONDecodeError:
        return False
    return True
