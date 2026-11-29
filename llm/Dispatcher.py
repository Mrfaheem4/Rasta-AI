import json

from llm.Tools import baseInstance, tools, toolSpecs
from llm.Validation import validateCall


def systemPrompt() -> str:
    count = len(baseInstance().stops)
    validList = ", ".join(str(i) for i in range(1, count + 1))
    return (
        f"You dispatch a delivery robot. Valid stops are ONLY {validList} "
        f"(any stop above {count} does not exist). "
        "Reply with one short Thought and one Action (or Final), passing ONLY parameters explicitly "
        "requested by the user:\n"
        "User: Start the route at cell [10, 10] and deliver everything.\n"
        'Thought: Start at [10, 10].\nAction: {"tool": "planRoute", "args": {"start": [10, 10]}}\n'
        "User: Plan a route that stays within a budget of 5.\n"
        'Thought: Budget 5.\nAction: {"tool": "planRoute", "args": {"maxCost": 5}}\n'
        "User: Plan a route that avoids road.\n"
        'Thought: Avoid road.\nAction: {"tool": "planRoute", "args": {"avoidTerrain": ["road"]}}\n'
        "User: Plan with the farthest Manhattan heuristic.\n"
        "Thought: Use manhattanFarthest.\n"
        'Action: {"tool": "planRoute", "args": {"heuristic": "manhattanFarthest"}}\n'
        "User: Deliver stop 3 then stop 6.\n"
        'Thought: Stop 3 then 6.\nAction: {"tool": "planRoute", "args": {"order": [3, 6]}}\n'
        "User: Deliver stop 3 first, avoid road, and stay within 750.\n"
        "Thought: Stop 3 first avoiding road within 750.\n"
        'Action: {"tool": "planRoute", "args": {"order": [3], "avoidTerrain": ["road"], "maxCost": 750}}\n'
        "User: Find the cheapest route for all parcels.\n"
        'Thought: Cheapest route.\nAction: {"tool": "planRoute", "args": {}}\n'
        "User: Route to stop 99.\n"
        f"Thought: Invalid stop (outside 1..{count}).\nFinal: Valid stops are 1..{count}.\n"
        "User: Observation: validation failed, the tool was not run: stop 99 does not exist\n"
        f"Thought: Refuse invalid stop.\nFinal: Valid stops are 1..{count}.\n"
        "User: How much do tunnels save between stop 3 and stop 5?\n"
        "Thought: Tunnel saving 3 to 5.\n"
        'Action: {"tool": "tunnelShortcut", "args": {"fromStop": 3, "toStop": 5}}\n'
        "User: Simulate one episode with seed 99.\n"
        'Thought: Simulate seed 99.\nAction: {"tool": "simulate", "args": {"seed": 99}}\n'
        "Available tools (JSON schema):\n" + json.dumps(toolSpecs, indent=1)
    )


def parseReply(reply: str):
    """Returns (thought, action dict or None, final text or None, error or None)."""
    if "Action:" in reply:
        head, rest = reply.split("Action:", 1)
        thought = head.replace("Thought:", "").strip()
        brace = rest.find("{")
        if brace < 0:
            return thought, None, None, "Action has no JSON object"
        try:
            action, _ = json.JSONDecoder().raw_decode(rest[brace:])
        except json.JSONDecodeError as err:
            return thought, None, None, f"invalid JSON in Action: {err}"
        if not isinstance(action, dict) or "tool" not in action:
            return thought, None, None, 'Action must be {"tool": ..., "args": {...}}'
        return thought, action, None, None
    if "Final:" in reply:
        head, final = reply.split("Final:", 1)
        return head.replace("Thought:", "").strip(), None, final.strip(), None
    return "", None, None, "reply has neither Action nor Final"


def emptyCounters() -> dict:
    return {"toolCalls": 0, "wrongTool": 0, "inventedArgs": 0, "invalidArgs": 0, "parseErrors": 0}


def initState(request: dict) -> dict:
    return {
        "messages": [
            {"role": "system", "content": systemPrompt()},
            {"role": "user", "content": request["text"]},
        ],
        "counters": emptyCounters(),
        "trace": [],
        "results": [],
        "final": None,
        "done": False,
    }


def stepState(state: dict, reply: str, validate: bool, stopAfterTool: bool = False) -> None:
    counters = state["counters"]
    state["messages"].append({"role": "assistant", "content": reply})
    thought, action, answer, error = parseReply(reply)
    if error:
        counters["parseErrors"] += 1
        observation = f"parse error: {error}. Reply with Thought, then Action JSON, or Final."
    elif action is None:
        state["final"] = answer
        state["trace"].append({"thought": thought, "action": None, "observation": None})
        state["done"] = True
        return
    elif action["tool"] not in tools:
        counters["wrongTool"] += 1
        observation = f"unknown tool {action['tool']!r}; available: {sorted(tools)}"
    else:
        name = action["tool"]
        args = action["args"] if "args" in action else {k: v for k, v in action.items() if k != "tool"}
        ok, errors, fixed = validateCall(name, args, baseInstance()) if validate else (True, [], args)
        if not ok:
            if any("invented" in e for e in errors):
                counters["inventedArgs"] += 1
            if any("invented" not in e for e in errors):
                counters["invalidArgs"] += 1
            observation = "validation failed, the tool was not run: " + "; ".join(errors)
        else:
            try:
                result = tools[name](**fixed)
            except (TypeError, ValueError, KeyError, IndexError) as err:
                counters["inventedArgs" if "unexpected keyword" in str(err) else "invalidArgs"] += 1
                observation = f"bad arguments: {err}"
            else:
                counters["toolCalls"] += 1
                state["results"].append({"tool": name, "args": fixed, "result": result})
                observation = json.dumps(result)
                state["trace"].append({"thought": thought, "action": action, "observation": result})
                state["messages"].append({"role": "user", "content": "Observation: " + observation})
                if stopAfterTool:
                    state["done"] = True
                return
    state["trace"].append({"thought": thought, "action": action, "observation": observation})
    state["messages"].append({"role": "user", "content": "Observation: " + observation})


def finishState(state: dict) -> dict:
    return {
        "final": state["final"],
        "trace": state["trace"],
        "results": state["results"],
        **state["counters"],
    }


def runDispatcher(request: dict, generate, validate: bool = True, maxTurns: int = 6) -> dict:
    state = initState(request)
    for _ in range(maxTurns):
        if state["done"]:
            break
        stepState(state, generate(state["messages"]), validate)
    return finishState(state)


def runDispatcherBatch(
    requests: list[dict],
    generateBatch,
    validate: bool = True,
    maxTurns: int = 2,
    stopAfterTool: bool = True,
    onTurn=None,
) -> list[dict]:
    states = [initState(req) for req in requests]
    for turn in range(maxTurns):
        active = [i for i, st in enumerate(states) if not st["done"]]
        if not active:
            break
        if onTurn is not None:
            onTurn(turn + 1, len(active))
        replies = generateBatch([states[i]["messages"] for i in active])
        for idx, reply in zip(active, replies, strict=True):
            stepState(states[idx], reply, validate, stopAfterTool=stopAfterTool)
    return [finishState(st) for st in states]


def runDirect(request: dict) -> dict:
    """Baseline: call the planner directly with the expected arguments (no LLM)."""
    expected = request["expected"]
    run = {"final": None, "trace": [], "results": [], **emptyCounters()}
    if expected["tool"] is None:
        return run
    result = tools[expected["tool"]](**expected["args"])
    run["toolCalls"] = 1
    run["results"].append({"tool": expected["tool"], "args": expected["args"], "result": result})
    run["trace"].append({"thought": "direct", "action": expected, "observation": result})
    return run


def checkPasses(check, result: dict) -> bool:
    kind, value = check[0], (check[1] if len(check) > 1 else None)
    if kind == "found":
        return result.get("found") == value
    if kind == "costAtMost":
        return result.get("cost") is not None and result["cost"] <= value
    if kind == "withinBudget":
        return result.get("withinBudget") == value
    if kind == "orderPrefix":
        return result.get("stopVisitOrder", [])[: len(value)] == value
    if kind == "terrainUnused":
        return result.get("terrainSteps", {}).get(value, 0) == 0
    if kind == "savingAtLeast":
        return "saving" in result and result["saving"] >= value
    if kind == "outcomeIn":
        return result.get("outcome") in value
    return False


def scoreRun(request: dict, run: dict) -> dict:
    expected = request["expected"]
    violations = []
    if expected["tool"] is None:
        if run["results"]:
            violations.append("called a tool although the request should be refused")
        return {
            "success": not violations,
            "cost": None,
            "toolCalls": run["toolCalls"],
            "violations": violations,
        }
    matching = [r for r in run["results"] if r["tool"] == expected["tool"]]
    if not matching:
        violations.append(f"no successful call to {expected['tool']}")
        return {"success": False, "cost": None, "toolCalls": run["toolCalls"], "violations": violations}
    result = matching[-1]["result"]
    for check in expected["checks"]:
        if not checkPasses(check, result):
            violations.append(f"failed {check}")
    return {
        "success": not violations,
        "cost": result.get("cost"),
        "toolCalls": run["toolCalls"],
        "violations": violations,
    }
