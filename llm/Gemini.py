"""Optional Google Gemini backend for the dispatcher (generateContent over REST).

It answers the same interface as the local model: messages in, one Thought/Action/Final string out.
Parsing, validation, grounding and confirmation stay in llm.Dispatcher and apply unchanged.
The API key is held in memory only and sent only in a header. Error texts are written here and never
quote the key, the request or Google's reply."""

import json
import os
import re
import time
from pathlib import Path

import httpx

from core.Config import members, stampLine
from llm.Model import ModelUnavailableError

apiUrl = "https://generativelanguage.googleapis.com/v1beta"
keyEnv = "GEMINI_API_KEY"
preferredModels = ("gemini-3.5-flash-lite", "gemini-3.6-flash", "gemini-3.8-flash")
defaultModel = preferredModels[0]
otherUses = re.compile(r"image|tts|live|audio|embedding|robotics|computer-use|omni|banana|translate")
timeoutSeconds = 30.0
maxOutputTokens = 2048  # thinking tokens can count towards this
stopStrings = ["\nObservation:"]
keyPattern = re.compile(r"[\x21-\x7e]{10,300}")
modelPattern = re.compile(r"[a-z0-9][a-z0-9.\-]{1,80}")
fallback = "You can switch to Local model or Direct tools."

reasons = {
    "noKey": "No Gemini API key is set. Open Set up provider and enter one.",
    "wrongKey": "Google did not accept the API key. Check it in Set up provider.",
    "refused": "Google refused the request for this key. Check the key's permissions and your region.",
    "billing": "Google asks for billing on this key or model. Check it in Google AI Studio.",
    "badModel": "This key cannot use the selected Gemini model. Pick another in Set up provider.",
    "rateLimit": "The Gemini rate limit was reached. Wait a minute and try again.",
    "dailyLimit": "The daily Gemini quota is used up. It resets at midnight Pacific time.",
    "timeout": "Gemini took too long to answer.",
    "offline": "Could not reach Google. Check the internet connection.",
    "unavailable": "Gemini is not available right now.",
    "blocked": "Gemini blocked this request and gave no answer.",
    "badReply": "Gemini sent a reply that could not be read.",
    "badRequest": "Gemini rejected the request. Try another model in Set up provider.",
}


class GeminiError(RuntimeError):
    """A failed Gemini call. str() is safe to show and to log."""

    def __init__(self, kind: str, retryAfter: float | None = None):
        super().__init__(f"{reasons[kind]} {fallback}")
        self.kind = kind
        self.reason = reasons[kind]
        self.retryAfter = retryAfter


def checkKey(value) -> str:
    key = value.strip() if isinstance(value, str) else ""
    if not key:
        raise GeminiError("noKey")
    if not keyPattern.fullmatch(key):
        raise GeminiError("wrongKey")
    return key


def checkModel(value) -> str:
    name = value.removeprefix("models/") if isinstance(value, str) else ""
    if not modelPattern.fullmatch(name):
        raise GeminiError("badModel")
    return name


identity = re.compile(
    "|".join([re.escape(name) for name, _ in members] + [rf"(?<![\d.]){cms}(?!\.?\d)" for _, cms in members]),
    re.IGNORECASE,
)


def withoutIdentity(text: str) -> str:
    """Remove the group stamp, member names, CMS IDs and the local home folder from outgoing text."""
    prefix = "Observation: "
    if text.startswith(prefix + "{"):
        try:
            result = json.loads(text[len(prefix) :])
        except ValueError:
            pass
        else:
            result.pop("stamp", None)
            text = prefix + json.dumps(result)
    return identity.sub("[removed]", text.replace(stampLine, "")).replace(str(Path.home()), "~")


def requestBody(chat: list[dict], model: str) -> dict:
    system = "\n".join(item["content"] for item in chat if item["role"] == "system")
    contents = [
        {
            "role": "model" if item["role"] == "assistant" else "user",
            "parts": [{"text": withoutIdentity(item["content"]) or "(empty reply)"}],
        }
        for item in chat
        if item["role"] != "system"
    ]
    # Recent models ignore temperature; older ones become repeatable with it.
    config = {"temperature": 0, "maxOutputTokens": maxOutputTokens, "stopSequences": stopStrings}
    if (
        not model.startswith("gemini-2") and "flash-lite" not in model
    ):  # flash-lite already defaults to minimal
        config["thinkingConfig"] = {"thinkingLevel": "LOW"}
    body = {"contents": contents, "generationConfig": config}
    if system:
        body["systemInstruction"] = {"parts": [{"text": withoutIdentity(system)}]}
    return body


def cutAfterAction(text: str) -> str:
    """Drop anything invented after the first complete Action object, as the local backend does."""
    head, found, rest = text.partition("Action:")
    brace = rest.find("{")
    if not found or brace < 0:
        return text
    try:
        _, end = json.JSONDecoder().raw_decode(rest[brace:])
    except json.JSONDecodeError:
        return text
    return head + found + rest[: brace + end]


def replyText(data) -> str:
    if not isinstance(data, dict):
        raise GeminiError("badReply")
    feedback = data.get("promptFeedback")
    if isinstance(feedback, dict) and feedback.get("blockReason"):
        raise GeminiError("blocked")
    try:
        candidate = data["candidates"][0]
        parts = candidate.get("content", {}).get("parts", [])
        text = "".join(part.get("text", "") for part in parts if not part.get("thought")).strip()
    except (KeyError, IndexError, TypeError, AttributeError):
        raise GeminiError("badReply") from None
    if not text:
        safety = candidate.get("finishReason") in ("SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII")
        raise GeminiError("blocked" if safety else "badReply")
    return cutAfterAction(text)


def retrySeconds(response: httpx.Response) -> float | None:
    found = re.search(r'"retryDelay"\s*:\s*"([\d.]+)s"', response.text)
    try:
        return float(found[1] if found else response.headers["retry-after"])
    except (KeyError, ValueError):
        return None


def errorFor(response: httpx.Response) -> GeminiError:
    """Map an HTTP error to one of our own messages. Google's text is only searched, never shown."""
    status, text = response.status_code, response.text
    if status == 401 or (status == 400 and re.search(r"API_KEY_INVALID|API key", text)):
        return GeminiError("wrongKey")
    if status == 429:
        daily = re.search(r"PerDay|quota_exceeded", text)
        return GeminiError("dailyLimit" if daily else "rateLimit", retrySeconds(response))
    if status in (408, 504):
        return GeminiError("timeout")
    kinds = {402: "billing", 403: "refused", 404: "badModel"}
    return GeminiError(kinds.get(status, "unavailable" if status >= 500 else "badRequest"))


class GeminiBackend:
    name = "gemini"

    def __init__(self, key: str, model: str = defaultModel):
        self._key = checkKey(key)
        self.model = checkModel(model)

    def __repr__(self):
        return f"GeminiBackend({self.model})"

    def send(self, method: str, path: str, **options) -> dict:
        try:
            response = httpx.request(
                method,
                f"{apiUrl}/{path}",
                headers={"x-goog-api-key": self._key},
                timeout=httpx.Timeout(timeoutSeconds, connect=10.0),
                follow_redirects=False,
                **options,
            )
        except httpx.ConnectTimeout:
            raise GeminiError("offline") from None
        except httpx.TimeoutException:
            raise GeminiError("timeout") from None
        except httpx.HTTPError:
            raise GeminiError("offline") from None
        if response.status_code != 200:
            raise errorFor(response)
        try:
            return response.json()
        except ValueError:
            raise GeminiError("badReply") from None

    def models(self) -> list[dict]:
        """Text models this key can use with generateContent: [{"id", "label"}]."""
        found, token = {}, None
        for _ in range(10):
            params = {"pageSize": 1000, **({"pageToken": token} if token else {})}
            page = self.send("GET", "models", params=params)
            if not isinstance(page, dict) or not isinstance(page.get("models", []), list):
                raise GeminiError("badReply")
            for item in filter(lambda entry: isinstance(entry, dict), page.get("models", [])):
                name = str(item.get("name", "")).removeprefix("models/")
                usable = "generateContent" in item.get("supportedGenerationMethods", [])
                if usable and name.startswith("gemini-") and not otherUses.search(name):
                    found[name] = str(item.get("displayName") or name)
            token = page.get("nextPageToken")
            if not token:
                break
        return [{"id": name, "label": label} for name, label in sorted(found.items())]

    def generate(self, messages: list[dict]) -> str:
        body = requestBody(messages, self.model)
        return replyText(self.send("POST", f"models/{self.model}:generateContent", json=body))


def pickDefault(models: list[dict]) -> str:
    names = [item["id"] for item in models]
    if not names:
        raise GeminiError("badModel")
    flash = [name for name in names if "flash" in name]
    return next((name for name in preferredModels if name in names), (flash or names)[-1])


class PacedBackend:
    """Gemini for the evaluation: spaced requests, and retries after limits and short outages.

    waitedSeconds counts the time spent waiting on purpose, so latency results can leave it out."""

    name = "gemini"
    maxTries = 6

    def __init__(self, backend: GeminiBackend, perMinute: float, sleep=time.sleep):
        if perMinute <= 0:
            raise ValueError("requests per minute must be positive")
        self.backend = backend
        self.gap = 60.0 / perMinute
        self.sleep = sleep
        self.nextStart = 0.0
        self.waitedSeconds = 0.0
        self.requests = 0

    def generate(self, messages: list[dict]) -> str:
        entered = time.perf_counter()
        for attempt in range(self.maxTries):
            pause = self.nextStart - time.monotonic()
            if pause > 0:
                self.sleep(pause)
            self.nextStart = time.monotonic() + self.gap
            self.requests += 1
            began = time.perf_counter()
            try:
                reply = self.backend.generate(messages)
            except GeminiError as error:
                if error.kind in ("badReply", "blocked"):
                    self.waitedSeconds += began - entered
                    return ""  # scored as a parse error, like an unusable local reply
                if error.kind not in ("rateLimit", "timeout", "offline", "unavailable"):
                    raise
                if attempt == self.maxTries - 1:
                    raise
                wait = max(error.retryAfter or 0.0, min(60.0, 5.0 * 2**attempt))
                self.nextStart = time.monotonic() + wait
            else:
                self.waitedSeconds += began - entered
                return reply
        raise AssertionError("unreachable")


def backendFromEnvironment(model: str | None = None, perMinute: float = 8.0) -> PacedBackend:
    key = os.environ.get(keyEnv, "")
    if not key.strip():
        raise ModelUnavailableError(f"gemini backend unavailable: set {keyEnv} in this terminal")
    return PacedBackend(GeminiBackend(key, model or defaultModel), perMinute)


active: dict = {}  # the app's Gemini backend, in memory only


def activeBackend() -> GeminiBackend | None:
    return active.get("backend")
