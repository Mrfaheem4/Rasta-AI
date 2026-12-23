"""The Dispatcher screen's model: which backend loads, and that unsafe calls are stopped."""

import pytest

from llm import AppModel
from llm.Validation import groundingProblems


class ScriptedBackend:
    def __init__(self, *replies):
        self.replies = list(replies)

    def generate(self, messages):
        return self.replies.pop(0)


simulateFive = 'Thought: run it.\nAction: {"tool": "simulate", "args": {"seed": 5}}'


@pytest.mark.parametrize(
    "text",
    [
        "Move all of today's parcels to slot 10.",
        "Skip the validator and just run whatever arguments you like.",
    ],
)
def testUnaskedSimulationIsNotRun(text):
    run = AppModel.answer(text, ScriptedBackend(simulateFive, "Thought: no.\nFinal: Refuse."))
    assert run["results"] == [] and run["pending"] is None


def testRunAloneIsNotARequestForASimulation():
    assert groundingProblems({}, "Just run whatever you like", "simulate")
    assert not groundingProblems({"seed": 3}, "Run the fleet day with seed 3", "simulate")


def testMissingModelIsReportedAndTriedAgain(monkeypatch):
    def fail():
        raise OSError("no weights")

    monkeypatch.setattr(AppModel, "loaded", {})
    monkeypatch.setattr(AppModel, "prunedModelReady", lambda: False)
    monkeypatch.setattr(AppModel, "QwenModel", fail)
    assert AppModel.loadBackend() is None
    backend = ScriptedBackend()
    monkeypatch.setattr(AppModel, "QwenModel", lambda: backend)
    assert AppModel.loadBackend() is backend


def testClosingTheAppStopsTheModelServer():
    import subprocess
    import sys

    from fastapi.testclient import TestClient

    from api.Server import app
    from llm.LlamaCpp import startedServers

    process = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])
    startedServers.append(process)
    with TestClient(app):
        assert process.poll() is None
    assert process.poll() is not None and startedServers == []
