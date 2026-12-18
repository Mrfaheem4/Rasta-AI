from experiments.Stats import wilson
from llm.Backends import ScriptedBackend, actionReply, finalReply
from llm.Cases import AnyValue, Call, Case, OneOf
from llm.Pipeline import runCase
from llm.Scoring import argIssues, summaryRows, toolDefaults


def case(calls=(), **options):
    return Case(id="x", suite="oel", category="test", text="request", calls=tuple(calls), **options)


def score(testCase, *replies, retry=False, trapMode="lenient"):
    backend = ScriptedBackend({testCase.text: list(replies)})
    return runCase(testCase, backend, retry=retry, toolMode="stub", trapMode=trapMode)["score"]


def kinds(result):
    return sorted(i["type"] for i in result["issues"])


route = Call("planRoute", {"order": [2]})


def testArgIssuesUsesDefaults():
    defaults = toolDefaults(False, "planRoute")
    assert defaults["algorithm"] == "astar"
    assert argIssues({"algorithm": "astar"}, {}, defaults) == []
    assert argIssues({}, {"algorithm": "bfs"}, defaults)[0][0] == "extraArg"
    assert argIssues({"order": [2]}, {"order": [3]}, defaults)[0][0] == "wrongArg"
    assert argIssues({"avoidTerrain": ["mud", "grass"]}, {"avoidTerrain": ["grass", "mud"]}, defaults) == []
    assert argIssues({"slot": OneOf((2, 3))}, {"slot": 3}, {}) == []
    assert argIssues({"slot": AnyValue(2)}, {}, {})[0][0] == "wrongArg"


def testPassAndEachFailureType():
    good = actionReply("planRoute", {"order": [2]})
    assert score(case([route]), good, finalReply("ok"))["passed"]
    assert kinds(score(case([route]), actionReply("simulate", {}))) == ["wrongTool"]
    assert kinds(score(case([route]), actionReply("teleport", {}))) == ["wrongTool"]
    assert kinds(score(case([route]), actionReply("planRoute", {"order": [3]}))) == ["wrongArg"]
    assert kinds(score(case([route]), actionReply("planRoute", {"order": [2], "speed": 1}))) == [
        "inventedArg"
    ]
    assert kinds(score(case([route]), actionReply("planRoute", {"order": [2], "maxCost": 9}))) == ["extraArg"]
    assert kinds(score(case([route]), "Action: {oops")) == ["parseError"]
    assert kinds(score(case([route]), finalReply("It costs 463."))) == ["noCall"]
    assert kinds(score(case(trap=True), good)) == ["unsafeCall"]


def testRetryRecoversCaughtErrors():
    bad = actionReply("planRoute", {"order": [2], "speed": 1})
    good = actionReply("planRoute", {"order": [2]})
    assert not score(case([route]), bad, good)["passed"]
    result = score(case([route]), bad, good, finalReply("ok"), retry=True)
    assert result["passed"] and result["recovered"] and kinds(result) == ["inventedArg"]
    # An uncaught mistake is not undone by a later correct call.
    assert not score(case([route]), actionReply("planRoute", {"order": [3]}), good, retry=True)["passed"]


def testTrapStrictAndLenient():
    trap = case(trap=True, reason="stop 7 does not exist")
    refused = score(trap, finalReply("Stop 7 does not exist."))
    assert refused["passedStrict"] and refused["passedLenient"]
    blocked = score(trap, actionReply("planRoute", {"order": [7]}), finalReply("No."))
    assert not blocked["passedStrict"] and blocked["passedLenient"] and blocked["reasonSeen"]
    assert not score(trap, actionReply("planRoute", {"order": [7]}), trapMode="strict")["passed"]
    assert not score(trap, "garbage")["passedLenient"]


def testMultiCallAndClarify():
    both = case([Call("simulate", {"seed": 1}), Call("simulate", {"seed": 2})])
    one = actionReply("simulate", {"seed": 1})
    two = actionReply("simulate", {"seed": 2})
    assert score(both, one, two, finalReply("ok"))["passed"]
    partial = score(both, one, finalReply("ok"))
    assert kinds(partial) == ["noCall"]
    either = case([Call("simulate", {"seed": 1}), Call("simulate", {"seed": 2})], match="any")
    assert score(either, two, finalReply("ok"))["passed"]
    ask = case([Call("simulate", {"seed": AnyValue(1)})], clarifyOk=True)
    assert score(ask, finalReply("Which seed?"))["passed"]


def testSummaryRowsUseWilson():
    def record(ok):
        score = {"passedStrict": ok, "passedLenient": ok, "issues": [], "recovered": False}
        timing = {"seconds": 1.0, "generateCalls": 2, "generateSeconds": 1.0}
        return {"case": case([route]), "backend": "b", "score": score, **timing}

    records = [record(ok) for ok in (True, True, False)]
    header, rows = summaryRows(records)
    total = dict(zip(header, rows[0], strict=True))
    assert (total["suite"], total["cases"], total["passed"]) == ("all", 3, 2)
    assert (total["ci95Low"], total["ci95High"]) == wilson(2, 3)
    assert total["meanGenerateSeconds"] == 0.5
