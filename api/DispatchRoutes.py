from functools import cache
from secrets import token_urlsafe
from threading import Lock
from time import monotonic

from fastapi import APIRouter
from pydantic import BaseModel, Field

from core.Config import stampLine
from llm.Dispatcher import executeProjectAction, runDispatcher
from llm.Model import QwenModel
from llm.Requests import projectRequests
from llm.Tools import baseInstance


class DispatchRequest(BaseModel):
    text: str = Field(min_length=1, max_length=4000)
    directAction: dict | None = None


class ConfirmRequest(BaseModel):
    token: str = Field(min_length=1, max_length=100)


@cache
def loadModel():
    try:
        model = QwenModel()
    except (ImportError, OSError, ValueError, RuntimeError):
        return None
    return model.generate


def envelope(action=None, ok=None, reason=None, result=None, *, token=None, status="completed"):
    return {
        "status": status,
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

    def savePending(action):
        token = token_urlsafe(24)
        now = monotonic()
        with pendingLock:
            for key, (expiry, *_) in tuple(pending.items()):
                if expiry <= now:
                    pending.pop(key)
            if len(pending) >= 64:
                pending.pop(next(iter(pending)))
            pending[token] = (now + 600, action, baseInstance())
        return token

    def runAction(action, *, confirmed=False):
        with searchLock:
            try:
                result = executeProjectAction(action.get("tool"), action.get("args", {}), confirmed=confirmed)
            except (FileNotFoundError, ValueError, TypeError) as error:
                return envelope(action, True, str(error), status="toolError")
        if result.get("status") == "validationFailed":
            return envelope(action, False, "; ".join(result["errors"]), status="rejected")
        if result.get("status") == "needsConfirmation":
            validated = result["pending"]
            return envelope(validated, True, token=savePending(validated), status="pending")
        return envelope(action, True, result=result)

    @router.get("/options")
    def options():
        return {
            "stamp": stampLine,
            "samples": [
                {"id": requestId, "text": text, "action": {"tool": tool, "args": args}}
                for requestId, text, tool, args, _ in projectRequests
                if requestId in {1, 4, 6, 8, 11}
            ],
        }

    @router.post("")
    def dispatch(req: DispatchRequest):
        if req.directAction is not None:
            return runAction(req.directAction)
        with searchLock:
            generate = loadModel()
            if generate is None:
                return envelope(
                    reason="Local model unavailable. Use Direct tools to run a structured action.",
                    status="modelUnavailable",
                )
            run = runDispatcher({"text": req.text}, generate, project=True)
        if run["needsConfirmation"]:
            action = run["pending"]
            return envelope(action, True, token=savePending(action), status="pending")
        if run["results"]:
            last = run["results"][-1]
            return envelope(
                {"tool": last["tool"], "args": last["args"]},
                True,
                result={**last["result"], "answer": run["final"]},
            )
        for step in reversed(run["trace"]):
            if step["observation"]:
                return envelope(step["action"], False, step["observation"], status="rejected")
        return envelope(result={"answer": run["final"]}, status="answered")

    @router.post("/confirm")
    def confirm(req: ConfirmRequest):
        with pendingLock:
            entry = pending.pop(req.token, None)
        if entry is None or entry[0] <= monotonic():
            return envelope(reason="This approval expired or was already used.", status="expired")
        _, action, instance = entry
        if instance is not baseInstance():
            return envelope(
                reason="The parameters changed after this proposal. Send the request again.", status="expired"
            )
        return runAction(action, confirmed=True)

    return router
