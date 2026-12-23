from secrets import token_urlsafe
from threading import Lock
from time import monotonic
from typing import Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from api.GeminiRoutes import requireLocalApp
from core.Config import stampLine
from llm.AppModel import answer, loadBackend, warmUp
from llm.DemoPrompts import demoSamples
from llm.Dispatcher import executeProjectAction
from llm.Gemini import GeminiError, activeBackend
from llm.ProjectTools import stampedProjectResult
from llm.Tools import baseInstance


class DispatchRequest(BaseModel):
    text: str = Field(min_length=1, max_length=4000)
    directAction: dict | None = None
    provider: Literal["local", "gemini"] = "local"


class ConfirmRequest(BaseModel):
    token: str = Field(min_length=1, max_length=100)


directMode = {"mode": "direct", "model": None}
localMode = {"mode": "local", "model": None}


def envelope(mode, action=None, ok=None, reason=None, result=None, *, token=None, status="completed"):
    return {
        "status": status,
        "answeredBy": mode,
        "toolCall": action,
        "validation": {"ok": ok, "reason": reason},
        "needsConfirm": token is not None,
        "token": token,
        "result": result,
        "stamp": stampLine,
    }


def dispatchRouter(searchLock):
    router = APIRouter(prefix="/dispatch")
    pending = {}
    pendingLock = Lock()

    def savePending(action, mode, instance):
        token = token_urlsafe(24)
        now = monotonic()
        with pendingLock:
            for key, (expiry, *_) in tuple(pending.items()):
                if expiry <= now:
                    pending.pop(key)
            if len(pending) >= 64:
                pending.pop(next(iter(pending)))
            pending[token] = (now + 600, action, instance, mode)
        return token

    def runAction(action, mode, *, confirmed=False):
        with searchLock:
            try:
                result = executeProjectAction(action.get("tool"), action.get("args", {}), confirmed=confirmed)
            except (FileNotFoundError, ValueError, TypeError) as error:
                return envelope(mode, action, True, str(error), status="toolError")
        if result.get("status") == "validationFailed":
            return envelope(mode, action, False, "; ".join(result["errors"]), status="rejected")
        if result.get("status") == "needsConfirmation":
            validated = result["pending"]
            token = savePending(validated, mode, baseInstance())
            return envelope(mode, validated, True, token=token, status="pending")
        return envelope(mode, action, True, result=result)

    def lockedTool(name, args):
        with searchLock:
            return stampedProjectResult(name, args)

    def runGemini(text):
        """Returns (mode, run). Only tool runs hold the search lock, not the waits for Google."""
        backend = activeBackend()
        mode = {"mode": "gemini", "model": backend and backend.model}
        try:
            if backend is None:
                raise GeminiError("noKey")
            return mode, answer(text, backend, lockedTool)
        except GeminiError as error:
            return mode, envelope(mode, reason=str(error), status="providerError")

    def runLocal(text):
        backend = loadBackend()
        if backend is not None:
            with searchLock:
                try:
                    return localMode, answer(text, backend)
                except (OSError, RuntimeError):
                    pass
        return localMode, envelope(
            localMode,
            reason="Local model unavailable. Use Direct tools to run a structured action.",
            status="modelUnavailable",
        )

    @router.get("/options")
    def options():
        warmUp()
        return {
            "stamp": stampLine,
            "samples": demoSamples(),
        }

    @router.post("")
    def dispatch(req: DispatchRequest, request: Request):
        if req.directAction is not None:
            return runAction(req.directAction, directMode)
        instance = baseInstance()
        if req.provider == "gemini":
            requireLocalApp(request)
            mode, run = runGemini(req.text)
        else:
            mode, run = runLocal(req.text)
        if "status" in run:  # already an envelope: the model could not answer
            return run
        if run["needsConfirmation"]:
            action = run["pending"]
            return envelope(mode, action, True, token=savePending(action, mode, instance), status="pending")
        if run["results"]:
            last = run["results"][-1]
            return envelope(
                mode,
                {"tool": last["tool"], "args": last["args"]},
                True,
                result={**last["result"], "answer": run["final"]},
            )
        for step in reversed(run["trace"]):
            if step["observation"]:
                return envelope(mode, step["action"], False, step["observation"], status="rejected")
        return envelope(mode, result={"answer": run["final"]}, status="answered")

    @router.post("/confirm")
    def confirm(req: ConfirmRequest):
        with pendingLock:
            entry = pending.pop(req.token, None)
        if entry is None or entry[0] <= monotonic():
            mode = entry[3] if entry else None
            return envelope(mode, reason="This approval expired or was already used.", status="expired")
        _, action, instance, mode = entry
        if instance is not baseInstance():
            return envelope(
                mode,
                reason="The parameters changed after this proposal. Send the request again.",
                status="expired",
            )
        return runAction(action, mode, confirmed=True)

    return router
