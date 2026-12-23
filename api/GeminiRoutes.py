"""Set up the optional Gemini provider. Only the desktop app's main process on this machine calls these
routes. None of them ever returns the key, and request bodies are checked by hand because FastAPI's
own validation errors repeat the input."""

from typing import Annotated, Any

from fastapi import APIRouter, Body, Depends, HTTPException, Request

from llm.Gemini import (
    GeminiBackend,
    GeminiError,
    active,
    activeBackend,
    checkKey,
    checkModel,
    defaultModel,
    pickDefault,
)

JsonBody = Annotated[Any, Body()]
localClients = {"127.0.0.1", "::1"}
localHosts = {"127.0.0.1", "localhost", "::1"}


def requireLocalApp(request: Request) -> None:
    """Refuse other machines, and web pages (they send an Origin or a foreign Host header)."""
    client = request.client.host if request.client else ""
    if client not in localClients or request.url.hostname not in localHosts or "origin" in request.headers:
        raise HTTPException(status_code=403, detail="Gemini can only be used from the app on this machine.")


def geminiRouter():
    router = APIRouter(prefix="/gemini", dependencies=[Depends(requireLocalApp)])

    def state(**extra):
        backend = activeBackend()
        return {"ok": True, "ready": backend is not None, "model": backend and backend.model, **extra}

    def failure(error: GeminiError, models=()):
        return state(ok=False, kind=error.kind, reason=str(error), models=list(models))

    def readFields(body: Any) -> tuple[str, str | None]:
        """The new key, or the one already in memory, and the chosen model."""
        fields = body if isinstance(body, dict) else {}
        current = activeBackend()
        key = checkKey(fields["key"]) if fields.get("key") else checkKey(current and current._key)
        return key, checkModel(fields["model"]) if fields.get("model") else None

    @router.get("/status")
    def status():
        return state()

    @router.get("/models")
    def models():
        try:
            backend = activeBackend()
            if backend is None:
                raise GeminiError("noKey")
            return state(models=backend.models())
        except GeminiError as error:
            return failure(error)

    @router.post("/setup")
    def setup(body: JsonBody = None):
        """Test a key and model with Google; keep them only if a small request works."""
        found = []
        try:
            key, model = readFields(body)
            found = GeminiBackend(key).models()
            chosen = GeminiBackend(key, model or pickDefault(found))
            chosen.generate([{"role": "user", "content": "Reply with the word OK."}])
        except GeminiError as error:
            return failure(error, found)
        active["backend"] = chosen
        return state(models=found)

    @router.post("/load")
    def load(body: JsonBody = None):
        """Take a key that was tested earlier, without calling Google."""
        try:
            key, model = readFields(body)
            active["backend"] = GeminiBackend(key, model or defaultModel)
        except GeminiError as error:
            return failure(error)
        return state()

    @router.post("/forget")
    def forget():
        active.clear()
        return state()

    return router
