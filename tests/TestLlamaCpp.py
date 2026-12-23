import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from llm import LlamaCpp
from llm.Backends import Backend, backendNames, makeBackend
from llm.Cases import buildCases
from llm.LlamaCpp import LlamaBackend, completeAction, llamaProblems
from llm.Model import ModelUnavailableError
from llm.Pipeline import runCases

action = 'Thought: Risk.\nAction: {"tool": "query_risk", "args": {"region": "west", "slot": 4}}'


class FakeLlamaServer(BaseHTTPRequestHandler):
    """Speaks the small part of the llama-server API that the backend uses."""

    requests: list = []

    def log_message(self, *args):
        pass

    def do_GET(self):
        body = b'{"status": "ok"}'
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        payload = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        type(self).requests.append(payload)
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        # The model goes on after the Action with an invented Final line; the backend must cut it.
        try:
            for piece in (action[:20], action[20:], '\nFinal: {"made": "up"}'):
                chunk = {"choices": [{"delta": {"content": piece}}]}
                self.wfile.write(f"data: {json.dumps(chunk)}\n\n".encode())
            self.wfile.write(b"data: [DONE]\n\n")
        except (ConnectionError, BrokenPipeError):
            pass  # the client hung up early, as intended


@pytest.fixture
def server(monkeypatch):
    FakeLlamaServer.requests = []
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), FakeLlamaServer)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    monkeypatch.setenv(LlamaCpp.urlEnv, f"http://127.0.0.1:{httpd.server_port}")
    yield FakeLlamaServer
    httpd.shutdown()


def testLlamaIsARegisteredBackend():
    assert "llama" in backendNames


def testCompleteActionNeedsTheWholeJsonObject():
    assert not completeAction("Thought: x")
    assert not completeAction('Thought: x\nAction: {"tool": "a", "args": {"b": 1')
    assert completeAction('Thought: x\nAction: {"tool": "a", "args": {"b": 1}}')
    assert not completeAction("Final: done {}")


def testBackendCutsTheReplyAfterTheAction(server):
    backend = LlamaBackend(grammar="root ::= x")
    assert isinstance(backend, Backend)
    reply = backend.generate([{"role": "system", "content": "s"}, {"role": "user", "content": "u"}])
    assert reply == action
    sent = server.requests[0]
    assert sent["temperature"] == 0 and sent["grammar"] == "root ::= x"
    assert sent["chat_template_kwargs"] == {"enable_thinking": False}
    assert "\nObservation:" in sent["stop"]


def testMissingServerOrGgufIsReportedNotRaisedLate(monkeypatch, tmp_path):
    monkeypatch.delenv(LlamaCpp.urlEnv, raising=False)
    monkeypatch.setenv(LlamaCpp.serverEnv, str(tmp_path / "nope"))
    monkeypatch.setenv(LlamaCpp.ggufEnv, str(tmp_path / "missing.gguf"))
    assert len(llamaProblems()) == 2
    with pytest.raises(ModelUnavailableError, match="llama backend unavailable"):
        makeBackend("llama", [])


def testRunCasesResumesFromItsCheckpoint(server, tmp_path):
    cases = buildCases("project", limit=2)
    backend = LlamaBackend()
    checkpoint = tmp_path / "run.jsonl"
    lines = []
    first = runCases(cases[:1], backend, toolMode="stub", log=lines.append, checkpoint=checkpoint)
    second = runCases(cases, backend, toolMode="stub", log=lines.append, checkpoint=checkpoint)
    assert [r["case"].id for r in second] == [c.id for c in cases]
    assert second[0]["score"] == first[0]["score"]
    assert "resumed from checkpoint" in lines[1]
    assert len(checkpoint.read_text().splitlines()) == 2


def testContextOverflowGivesAnEmptyReply(monkeypatch):
    import urllib.error

    body = b'{"error": {"type": "exceed_context_size_error"}}'

    def refuse(*args, **kwargs):
        raise urllib.error.HTTPError("http://x", 400, "Bad Request", {}, __import__("io").BytesIO(body))

    monkeypatch.setenv(LlamaCpp.urlEnv, "http://127.0.0.1:1")
    monkeypatch.setattr(LlamaBackend, "waitUntilReady", lambda self, timeout=0: None)
    monkeypatch.setattr(LlamaCpp.urllib.request, "urlopen", refuse)
    assert LlamaBackend().generate([{"role": "user", "content": "u"}]) == ""


def testGrammarNamesEveryToolAndItsArguments():
    from llm.Grammar import buildGrammar

    grammar = buildGrammar()
    for name in ("planRoute", "plan_route", "simulate", "reschedule", "query_risk", "tunnelShortcut"):
        assert f'"\\"{name}\\""' in grammar
    assert grammar.startswith("root ::=") and '"\\"parcelClass\\""' in grammar


def testPromptV6AddsTheRules():
    from llm.Prompt import buildSystemPrompt

    assert "one call for each" in buildSystemPrompt(True, True, "v6")
    assert "one call for each" not in buildSystemPrompt(True, True, "v5")
    assert "disrupted is true only" in buildSystemPrompt(True, True, "v6")
