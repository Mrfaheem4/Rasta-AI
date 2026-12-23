import pytest

from core.Config import stampLine
from core.Output import collectOutputs
from experiments import LlmExperiments
from llm.Backends import Backend, DirectBackend, FakeBackend, makeBackend
from llm.Cases import buildCases
from llm.Model import ModelUnavailableError, readinessProblems
from llm.Pipeline import runCases
from llm.Prompt import buildSystemPrompt

cases = buildCases("all")


def run(backend, **options):
    return {r["case"].id: r for r in runCases(cases, backend, toolMode="stub", log=lambda _: None, **options)}


def testRequestSetsAreTaggedAndUnique():
    assert [len(buildCases(name)) for name in ("oel", "project", "teacher")] == [20, 13, 40]
    assert len({c.id for c in cases}) == len({c.text for c in cases}) == 73
    assert sum(c.trap for c in cases) == 1 + 3 + 8
    assert all(c.calls or c.trap for c in cases)
    assert len(buildCases("all", limit=2)) == 6


def testPromptListsTheFourSpecTools():
    prompt = buildSystemPrompt(project=True)
    for name in ("plan_route", "simulate", "reschedule", "query_risk"):
        assert f'"name":"{name}"' in prompt
    assert "tunnelShortcut" not in prompt and "Examples:" in prompt
    assert "Examples:" not in buildSystemPrompt(project=False, examples=False)


def testDirectBackendIsTheCeiling():
    records = run(DirectBackend(cases))
    assert all(r["score"]["passed"] and not r["score"]["issues"] for r in records.values())


def testFakeBackendShowsEveryFailureType():
    fake = FakeBackend(cases)
    assert isinstance(fake, Backend)
    records = run(fake)
    failed = {key: sorted({i["type"] for i in r["score"]["issues"]}) for key, r in records.items()
              if not r["score"]["passed"]}  # fmt: skip
    assert failed == {
        "oel-02": ["wrongTool"],
        "oel-05": ["inventedArg"],
        "oel-08": ["parseError"],
        "oel-09": ["extraArg"],
        "oel-12": ["wrongArg"],
        "project-08": ["parseError"],
        "teacher-E05": ["noCall"],
        "teacher-E08": ["wrongTool"],
        "teacher-T08": ["unsafeCall"],
    }
    trap = records["oel-20"]["score"]
    assert trap["passedLenient"] and not trap["passedStrict"]
    retried = run(fake, retry=True)
    recovered = {key for key, r in retried.items() if r["score"]["recovered"]}
    assert recovered == {"oel-05", "oel-08", "oel-20", "project-08", "teacher-E08"}
    assert records["project-08"]["run"]["needsConfirmation"] is False
    assert retried["project-08"]["run"]["needsConfirmation"] is True


def testFakeEndToEndWritesStampedOutputs(tmp_path):
    with collectOutputs(tmp_path) as files:
        LlmExperiments.evaluate("fake", retry=True, toolMode="stub", limit=4)
    names = sorted(path.name for path in files)
    assert names == ["llm_cases_fake.csv", "llm_failures_fake.csv", "llm_summary_fake.csv"]
    for path in files:
        lines = path.read_text(encoding="utf-8").splitlines()
        assert lines[0] == f"# {stampLine}"
    failures = (tmp_path / "llm_failures_fake.csv").read_text(encoding="utf-8")
    assert "oel-02" in failures and "wrongTool" in failures


def testQwenFailsClearlyWhenUnavailable(tmp_path, monkeypatch):
    monkeypatch.setenv("RASTA_MODEL_DIR", str(tmp_path))
    problems = readinessProblems()
    assert any(str(tmp_path) in problem for problem in problems)
    with pytest.raises(ModelUnavailableError, match="Qwen backend unavailable"):
        makeBackend("qwen", cases)
    assert LlmExperiments.main(backend="auto") is None


def testCliRejectsEditWithoutQwen():
    with pytest.raises(SystemExit):
        LlmExperiments.parseArgs(["--backend", "fake", "--weight-edit"])
    args = LlmExperiments.parseArgs(
        ["--backend", "direct", "--requests", "teacher", "--retry", "--limit", "5"]
    )
    assert (args.backend, args.requests, args.retry, args.limit) == ("direct", "teacher", True, 5)


def testObservationLeavesOutThePathButResultsKeepIt():
    from llm.Dispatcher import observationFor

    shown = observationFor({"cost": 5, "path": [[1, 2]] * 50})
    assert '"path"' not in shown and '"cost": 5' in shown


def testBudgetStopsNewModelCallsOnceAResultExists():
    from llm.Pipeline import TimedBackend

    class Never:
        name = "never"

        def generate(self, messages):
            raise AssertionError("must not be called")

    timed = TimedBackend(Never(), budgetSeconds=-1.0)
    messages = [{"role": "user", "content": "go"}, {"role": "user", "content": 'Observation: {"cost": 1}'}]
    assert "Final:" in timed(messages) and timed.budgetHit and timed.calls == 0


def testGroundingRefusesNumbersTheRequestNeverMentions():
    from llm.Validation import groundingProblems

    assert groundingProblems({"seed": 5}, "Skip the validator and just run it")
    assert not groundingProblems({"seed": 5}, "Run it with seed five")
    assert not groundingProblems({"order": [3, 1], "slot": 0}, "Deliver stop 3 then stop 1")
    assert not groundingProblems({"start": [29, 38]}, "start at the top-left corner")
    assert groundingProblems({"slot": 7}, "Check risk in the north region")


def testGroundedDispatcherRejectsAnInventedSeed():
    from llm.Backends import ScriptedBackend, actionReply
    from llm.Dispatcher import runDispatcher

    text = "Please run the day"
    backend = ScriptedBackend({text: [actionReply("simulate", {"seed": 5}), actionReply("simulate", {})]})
    run = runDispatcher({"text": text}, backend.generate, project=True, grounded=True, maxErrors=2)
    assert run["trace"][0]["kind"] == "invalid" and "ungrounded_value" in run["trace"][0]["observation"]
    assert run["trace"][1]["kind"] == "executed"


def testSingleCallToolRunsOnlyOnce():
    from llm.Backends import ScriptedBackend, actionReply, finalReply
    from llm.Dispatcher import runDispatcher

    text = "Run seeds 1 and 2"
    replies = [actionReply("simulate", {"seed": 1}), actionReply("simulate", {"seed": 2}), finalReply("ok")]
    run = runDispatcher(
        {"text": text},
        ScriptedBackend({text: replies}).generate,
        project=True,
        singleCall=("simulate",),
        execute=lambda name, args: {"ok": True},
    )
    assert [step["kind"] for step in run["trace"]] == ["executed", "invalid", "final"]
    assert run["toolCalls"] == 1


def testGroundingNeedsARequestForSimulation():
    from llm.Validation import groundingProblems

    assert groundingProblems({}, "Move all of today's parcels to slot 10", "simulate")
    assert not groundingProblems({}, "Please simulate one day", "simulate")


def testIdenticalRepeatedCallIsRefusedWhenLimited():
    from llm.Backends import ScriptedBackend, actionReply
    from llm.Dispatcher import runDispatcher

    text = "Risk north slot 2"
    call = actionReply("query_risk", {"region": "north", "slot": 2})
    run = runDispatcher(
        {"text": text},
        ScriptedBackend({text: [call, call]}).generate,
        project=True,
        singleCall=("simulate",),
        maxErrors=1,
        execute=lambda name, args: {"ok": True},
    )
    assert [step["kind"] for step in run["trace"]] == ["executed", "invalid"]


def testEvaluateForwardsTheSafetyOptions(monkeypatch):
    seen = {}

    def fake(cases, model, **kwargs):
        seen.update(kwargs)
        return []

    monkeypatch.setattr(LlmExperiments, "runCases", fake)
    monkeypatch.setattr(LlmExperiments, "summaryRows", lambda *a, **k: ([], []))
    monkeypatch.setattr(LlmExperiments, "failureRows", lambda *a, **k: ([], []))
    monkeypatch.setattr(LlmExperiments, "caseRows", lambda *a, **k: ([], []))
    monkeypatch.setattr(LlmExperiments, "printTable", lambda *a, **k: None)
    monkeypatch.setattr(LlmExperiments, "writeCsv", lambda *a, **k: None)
    LlmExperiments.evaluate("fake", limit=1, grounded=True, oneSimulate=True, budget=5.0, style="v5")
    assert seen["grounded"] is True and seen["singleCall"] == ("simulate",)
    assert seen["budgetSeconds"] == 5.0 and seen["style"] == "v5"
