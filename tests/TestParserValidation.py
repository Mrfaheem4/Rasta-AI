from llm.Dispatcher import parseReply
from llm.Tools import baseInstance
from llm.Validation import validateCall, validateProjectCall


def testParseAction():
    thought, action, final, error = parseReply(
        'Thought: Plan it.\nAction: {"tool": "planRoute", "args": {"order": [2]}} trailing text'
    )
    assert (thought, final, error) == ("Plan it.", None, None)
    assert action == {"tool": "planRoute", "args": {"order": [2]}}


def testParseFinal():
    assert parseReply("Thought: No.\nFinal: Stop 7 does not exist.") == (
        "No.",
        None,
        "Stop 7 does not exist.",
        None,
    )


def testParseErrors():
    assert parseReply('Action: {"tool": "planRoute", "args": {"maxCost": 5}')[3].startswith("invalid JSON")
    assert parseReply('Action: {"reschedule": {"slot": 7}}')[3].startswith("Action must be")
    assert parseReply("Action: planRoute please")[3] == "Action has no JSON object"
    assert parseReply("I would plan a route.")[3] == "reply has neither Action nor Final"


def oel(name, args):
    return validateCall(name, args, baseInstance())


def project(name, args):
    return validateProjectCall(name, args, baseInstance())


def testOelValidation():
    assert oel("planRoute", {"order": [3], "maxCost": 500}) == (True, [], {"order": [3], "maxCost": 500})
    ok, errors, _ = oel("planRoute", {"speed": "fast"})
    assert not ok and "invented argument 'speed'" in errors[0]
    assert "stop 0 does not exist" in oel("planRoute", {"order": [0]})[1][0]
    assert "blocked cell" in oel("planRoute", {"start": [0, 5]})[1][0]
    assert "maxCost must be positive" in oel("planRoute", {"maxCost": -50})[1][0]
    assert "must be one of" in oel("planRoute", {"algorithm": "ids"})[1][0]
    assert oel("tunnelShortcut", {"fromStop": 1})[1] == ["missing required argument 'toStop'"]
    # Lenient coercion: a numeric string becomes an int.
    assert oel("simulate", {"seed": "7"})[2] == {"seed": 7}


def testProjectValidation():
    assert project("query_risk", {"region": "east", "slot": 2})[0]
    assert any(
        e.startswith("invalid_value") for e in project("query_risk", {"region": "airport", "slot": 2})[1]
    )
    assert any(e.startswith("invalid_slot") for e in project("query_risk", {"region": "east", "slot": 12})[1])
    args = {"event": "vehicle_breakdown", "slot": 7, "vehicle": 7}
    assert any(e.startswith("invalid_vehicle") for e in project("reschedule", args)[1])
    args = {"event": "vehicle_breakdown", "slot": 7, "count": 2}
    errors = project("reschedule", args)[1]
    assert "missing_argument: vehicle" in errors and "invalid_event_argument: count" in errors
    assert project("simulate", {"seed": "1"})[1][0].startswith("invalid_value")  # strict: no coercion
    assert project("plan_route", {"riskAware": True})[1] == ["invented_argument: riskAware"]
