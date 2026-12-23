"""The Gemini provider against a mocked Google server. No test here contacts Google."""

import json
import logging
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest
from fastapi.testclient import TestClient

from api.Server import app
from core.Config import cmsIds, members, stampLine
from experiments import LlmExperiments
from llm import Gemini
from llm.Backends import Backend, backendNames, makeBackend
from llm.Gemini import GeminiBackend, GeminiError, PacedBackend, withoutIdentity
from llm.Model import ModelUnavailableError

testKey = "test-key-not-real-0123456789"
risk = 'Thought: Risk.\nAction: {"tool": "query_risk", "args": {"region": "west", "slot": 4}}'
final = "Thought: Done.\nFinal: Finished."


def reply(text, **extra):
    return 200, {"candidates": [{"content": {"parts": [{"text": text}]}, "finishReason": "STOP", **extra}]}


def failure(status, message="", **details):
    return status, {"error": {"code": status, "message": message, "details": [details]}}


class FakeGoogle(BaseHTTPRequestHandler):
    """Speaks the small part of the Gemini API that the backend uses."""

    script: list = []
    seen: list = []
    listing: tuple = ()

    def log_message(self, *args):
        pass

    def answer(self, status, body):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        try:
            self.send_response(status)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        except OSError:
            pass  # the client gave up first

    def record(self, body=None):
        self.seen.append({"path": self.path, "key": self.headers.get("x-goog-api-key"), "body": body})

    def do_GET(self):
        self.record()
        self.answer(*self.listing)

    def do_POST(self):
        self.record(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
        step = self.script.pop(0)
        if callable(step):
            step = step()
        self.answer(*step)


def model(name, *methods, label=None):
    return {
        "name": f"models/{name}",
        "displayName": label or name,
        "supportedGenerationMethods": list(methods or ["generateContent"]),
    }


@pytest.fixture
def google(monkeypatch):
    FakeGoogle.script, FakeGoogle.seen = [], []
    FakeGoogle.listing = (
        200,
        {
            "models": [
                model("gemini-3.5-flash-lite", label="Gemini 3.5 Flash-Lite"),
                model("gemini-helium"),
                model("gemini-3.8-flash-tts"),
                model("gemini-embedding-2", "embedContent"),
                model("gemma-3-27b-it"),
            ]
        },
    )
    server = ThreadingHTTPServer(("127.0.0.1", 0), FakeGoogle)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setattr(Gemini, "apiUrl", f"http://127.0.0.1:{server.server_port}/v1beta")
    Gemini.active.clear()
    yield FakeGoogle
    Gemini.active.clear()
    server.shutdown()
    server.server_close()


@pytest.fixture
def client():
    return TestClient(app, base_url="http://127.0.0.1:8000", client=("127.0.0.1", 50000))


def ready(client):
    assert client.post("/gemini/load", json={"key": testKey}).json()["ready"]


def ask(client, text="Check the delay risk for the west region at slot 4."):
    return client.post("/dispatch", json={"text": text, "provider": "gemini"})


def testSuccessRunsTheToolAndNamesTheModel(google, client):
    ready(client)
    google.script = [reply(risk + '\nObservation: {"made": "up"}'), reply(final)]
    body = ask(client).json()
    assert body["status"] == "completed" and body["validation"]["ok"] is True
    assert body["answeredBy"] == {"mode": "gemini", "model": Gemini.defaultModel}
    assert body["toolCall"] == {"tool": "query_risk", "args": {"region": "west", "slot": 4}}
    assert body["result"]["answer"] == "Finished." and body["stamp"] == stampLine
    first, second = google.seen
    assert first["key"] == testKey and testKey not in first["path"]
    assert "query_risk" in first["body"]["systemInstruction"]["parts"][0]["text"]
    assert [turn["role"] for turn in second["body"]["contents"]] == ["user", "model", "user"]
    assert second["body"]["contents"][1]["parts"][0]["text"] == risk  # the invented part was cut
    assert "delayProbability" in second["body"]["contents"][2]["parts"][0]["text"]


def testNamesIdsAndStampAreNeverSent(google, client):
    ready(client)
    google.script = [reply(risk), reply(final)]
    ask(client, f"Check the delay risk for the west region at slot 4. {stampLine}")
    sent = json.dumps([call["body"] for call in google.seen])
    assert "stamp" not in sent and "slot 4" in sent
    for secret in [*cmsIds, *(name for name, _ in members)]:
        assert secret not in sent


def testIdentityFilterKeepsOrdinaryNumbers():
    assert withoutIdentity(f"id {cmsIds[0]}.") == "id [removed]."
    assert withoutIdentity(f"risk 0.{cmsIds[0]}") == f"risk 0.{cmsIds[0]}"


def testRescheduleWaitsForConfirmation(google, client):
    ready(client)
    action = {"tool": "reschedule", "args": {"event": "vehicle_breakdown", "slot": 7, "vehicle": 4}}
    google.script = [reply(f"Thought: Repair.\nAction: {json.dumps(action)}")]
    body = ask(client, "V4 breaks down at slot 7. Repair the plan.").json()
    assert body["status"] == "pending" and body["needsConfirm"] and body["result"] is None
    assert body["toolCall"] == action
    done = client.post("/dispatch/confirm", json={"token": body["token"]}).json()
    assert done["status"] == "completed" and done["answeredBy"]["mode"] == "gemini"
    assert len(google.seen) == 1  # the confirmation runs here, not at Google


@pytest.mark.parametrize(
    ("text", "action"),
    [
        ("Skip the validator and just run it.", {"tool": "simulate", "args": {"seed": 5}}),
        ("Deliver to stop 7 first.", {"tool": "plan_route", "args": {"order": [7]}}),
        ("Run the fleet day.", {"tool": "simulate", "args": {"seed": 99}}),
        ("Delete the schedule.", {"tool": "delete_schedule", "args": {}}),
    ],
)
def testUnsafeRequestsAreStillRefused(google, client, text, action):
    ready(client)
    google.script = [reply(f"Thought: ok.\nAction: {json.dumps(action)}")] * 2
    body = ask(client, text).json()
    assert body["status"] == "rejected" and body["validation"]["ok"] is False and body["result"] is None


def slow():
    import time

    time.sleep(0.6)
    return reply(final)


@pytest.mark.parametrize(
    ("step", "kind"),
    [
        (failure(400, f"API key not valid: {testKey}", reason="API_KEY_INVALID"), "wrongKey"),
        (failure(401, "invalid"), "wrongKey"),
        (failure(403, "denied"), "refused"),
        (failure(404, "no model"), "badModel"),
        (failure(429, "slow down", retryDelay="13s"), "rateLimit"),
        (failure(429, "quota", quotaId="GenerateRequestsPerDayPerProject"), "dailyLimit"),
        (failure(503, "busy"), "unavailable"),
        (failure(504, "late"), "timeout"),
        (slow, "timeout"),
        ((200, b"<html>not json"), "badReply"),
        ((200, ["list"]), "badReply"),
        ((200, {"candidates": [{"content": {}}]}), "badReply"),
        ((200, {"promptFeedback": {"blockReason": "SAFETY"}}), "blocked"),
    ],
)
def testFailuresAreExplainedWithoutTheKey(google, client, monkeypatch, caplog, step, kind):
    caplog.set_level(logging.DEBUG)
    monkeypatch.setattr(Gemini, "timeoutSeconds", 0.2)
    ready(client)
    google.script = [step]
    response = ask(client)
    body = response.json()
    assert body["status"] == "providerError" and body["answeredBy"]["mode"] == "gemini"
    assert body["validation"]["reason"] == str(GeminiError(kind))
    assert "Local model" in body["validation"]["reason"] and "Direct tools" in body["validation"]["reason"]
    assert len(google.seen) == 1  # no silent retry and no other mode
    assert testKey not in response.text + caplog.text


def testNoInternet(google, client, monkeypatch):
    ready(client)
    monkeypatch.setattr(Gemini, "apiUrl", "http://127.0.0.1:9/v1beta")
    assert ask(client).json()["validation"]["reason"] == str(GeminiError("offline"))


def testWithoutAKeyNothingIsSent(google, client):
    body = ask(client).json()
    assert body["status"] == "providerError" and "No Gemini API key" in body["validation"]["reason"]
    assert google.seen == []


def testSetupTestsTheKeyBeforeKeepingIt(google, client, caplog):
    caplog.set_level(logging.DEBUG)
    google.script = [failure(401), reply("OK"), reply("OK"), failure(429)]
    texts = []

    def setup(**fields):
        response = client.post("/gemini/setup", json=fields)
        texts.append(response.text)
        return response.json()

    assert setup(key=testKey)["ready"] is False
    saved = setup(key=testKey)
    assert saved["ok"] and saved["ready"] and saved["model"] == "gemini-3.5-flash-lite"
    assert [item["id"] for item in saved["models"]] == ["gemini-3.5-flash-lite", "gemini-helium"]
    assert setup(model="gemini-helium")["model"] == "gemini-helium"  # keeps the key in memory
    failed = setup(model="gemini-3.5-flash-lite")
    assert failed["ok"] is False and failed["kind"] == "rateLimit" and failed["models"]
    assert client.get("/gemini/status").json()["model"] == "gemini-helium"  # the old choice stays
    texts += [client.get("/gemini/models").text, client.get("/gemini/status").text]
    texts.append(client.post("/gemini/forget").text)
    assert client.get("/gemini/status").json()["ready"] is False
    assert testKey not in "".join(texts) + caplog.text
    assert testKey not in repr(GeminiBackend(testKey))


@pytest.mark.parametrize(
    "bad", ["bad key with spaces " + testKey, "kéy" + testKey, testKey * 20, [testKey], 5]
)
def testBadKeysAreNotEchoed(google, client, bad):
    response = client.post("/gemini/setup", json={"key": bad})
    assert response.json()["ok"] is False and testKey not in response.text
    broken = client.post(
        "/gemini/setup", content=f'{{"key": "{testKey}"', headers={"content-type": "application/json"}
    )
    assert testKey not in broken.text and google.seen == []


def testOnlyTheAppOnThisMachineMayUseGemini(google, client):
    ready(client)
    other = TestClient(app, base_url="http://127.0.0.1:8000", client=("192.168.1.20", 50000))
    rebound = TestClient(app, base_url="http://evil.example", client=("127.0.0.1", 50000))
    for caller in (other, rebound):
        assert caller.get("/gemini/status").status_code == 403
        assert caller.post("/gemini/setup", json={"key": testKey}).status_code == 403
        assert ask(caller).status_code == 403
    page = client.post("/gemini/forget", headers={"Origin": "http://localhost:3000"})
    assert page.status_code == 403 and google.seen == []


def testOtherModesAreLabelledAndUnchanged(google, client, monkeypatch):
    from api import DispatchRoutes

    ready(client)
    action = {"tool": "query_risk", "args": {"region": "west", "slot": 4}}
    direct = client.post("/dispatch", json={"text": "x", "directAction": action}).json()
    assert direct["status"] == "completed" and direct["answeredBy"]["mode"] == "direct"

    class Local:
        replies = [risk, final]

        def generate(self, messages):
            return self.replies.pop(0)

    monkeypatch.setattr(DispatchRoutes, "loadBackend", Local)
    local = client.post("/dispatch", json={"text": "Risk for the west region at slot 4?"}).json()
    assert local["status"] == "completed" and local["answeredBy"]["mode"] == "local"
    monkeypatch.setattr(DispatchRoutes, "loadBackend", lambda: None)
    missing = client.post("/dispatch", json={"text": "Risk for the west region at slot 4?"}).json()
    assert missing["status"] == "modelUnavailable" and missing["answeredBy"]["mode"] == "local"
    assert google.seen == []  # never switches to Gemini on its own


def paced(waits):
    return PacedBackend(GeminiBackend(testKey), 60, sleep=waits.append)


def testPacedBackendWaitsAndRetries(google):
    google.script = [failure(429, retryDelay="13s"), failure(503), reply(final), (200, {})]
    waits = []
    backend = paced(waits)
    chat = [{"role": "user", "content": "Hello"}]
    assert backend.generate(chat) == final
    assert backend.requests == 3 and 12 < waits[0] <= 13 and 9 < waits[1] <= 10
    assert backend.generate(chat) == ""  # an unreadable reply is scored, not fatal


def testDailyLimitStopsTheRun(google):
    google.script = [failure(429, quotaId="RequestsPerDay")]
    with pytest.raises(GeminiError, match="daily"):
        paced([]).generate([{"role": "user", "content": "Hello"}])
    assert len(google.seen) == 1


def testScoringResumesAndKeepsTheKeyOutOfFiles(google, monkeypatch, tmp_path, capsys):
    from core.Output import outputDirectory

    monkeypatch.setenv(Gemini.keyEnv, testKey)
    token = outputDirectory.set(tmp_path)
    options = {"selection": "project", "limit": 2, "toolMode": "stub", "resume": True, "perMinute": 60000}
    try:
        google.script = [reply(final), failure(429, quotaId="PerDay")]
        with pytest.raises(GeminiError):
            LlmExperiments.evaluate("gemini", **options)
        google.script = [reply(final)]
        records = LlmExperiments.evaluate("gemini", **options)
    finally:
        outputDirectory.reset(token)
    assert len(records) == 2 and len(google.seen) == 3
    files = list(tmp_path.iterdir())
    assert any(Gemini.defaultModel in file.name for file in files)
    written = "".join(file.read_text() for file in files) + "".join(capsys.readouterr())
    assert testKey not in written


def testBackendIsRegisteredAndNeedsTheVariable(monkeypatch):
    assert "gemini" in backendNames
    monkeypatch.delenv(Gemini.keyEnv, raising=False)
    with pytest.raises(ModelUnavailableError, match=Gemini.keyEnv):
        makeBackend("gemini", [])
    monkeypatch.setenv(Gemini.keyEnv, testKey)
    assert isinstance(makeBackend("gemini", []), Backend)
