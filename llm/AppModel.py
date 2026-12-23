"""The model behind the Dispatcher screen: the pruned Qwen3.5-2B on llama.cpp when it is installed,
otherwise the original weights through transformers."""

import os
from pathlib import Path
from threading import Lock, Thread

from llm.Dispatcher import runDispatcher
from llm.LlamaCpp import LlamaBackend, ggufEnv, llamaProblems, serverEnv, urlEnv
from llm.Model import QwenModel, threadsEnv
from llm.Pipeline import TimedBackend
from llm.Prompt import buildSystemPrompt

modelsDir = Path(__file__).resolve().parents[1] / "models"
defaultGguf = modelsDir / "qwen3.5-2b-vocab-Q4_K_M.gguf"
defaultServer = modelsDir / "llama-server"
promptStyle = "v5"
budgetSeconds = 12  # no new model call after this once a tool result is in
maxTurns = 3
scoredThreads = 6  # a different thread count changes some replies, so use the one that was scored

modelLock = Lock()
loaded: dict = {}


def useInstalledFiles():
    """Point the llama.cpp settings at the files in models/ unless the user has set their own."""
    for name, path in ((ggufEnv, defaultGguf), (serverEnv, defaultServer)):
        if not os.environ.get(name) and path.is_file():
            os.environ[name] = str(path)
    if os.environ.get(ggufEnv) and not os.environ.get(threadsEnv):
        os.environ[threadsEnv] = str(min(scoredThreads, os.cpu_count() or scoredThreads))


def prunedModelReady() -> bool:
    useInstalledFiles()
    return bool(os.environ.get(urlEnv)) or not llamaProblems()


def loadBackend():
    """Load the model once. Returns None when no local model can run."""
    with modelLock:
        backend = loaded.get("backend")
        process = getattr(backend, "process", None)
        if process is not None and process.poll() is not None:
            backend = None  # the server stopped: start it again
        if backend is None:
            try:
                backend = LlamaBackend() if prunedModelReady() else QwenModel()
                if isinstance(backend, LlamaBackend):
                    # The server then has the long system prompt in its cache before the first request.
                    backend.generate(
                        [
                            {"role": "system", "content": buildSystemPrompt(True, style=promptStyle)},
                            {"role": "user", "content": "Hello"},
                        ]
                    )
            except (ImportError, OSError, ValueError, RuntimeError):
                return None
            loaded["backend"] = backend
        return backend


def warmUp():
    """Load the pruned model in the background, so the first request does not wait for it."""
    if "backend" not in loaded and prunedModelReady():
        Thread(target=loadBackend, daemon=True).start()


def answer(text: str, backend, execute=None) -> dict:
    """Run one request with the settings that were scored, plus the checks against unsafe calls."""
    return runDispatcher(
        {"text": text},
        TimedBackend(backend, budgetSeconds),
        maxTurns=maxTurns,
        project=True,
        prompt=buildSystemPrompt(True, style=promptStyle),
        maxErrors=2,
        grounded=True,
        singleCall=("simulate",),
        execute=execute,
    )
