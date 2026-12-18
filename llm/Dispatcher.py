import json

from core.Config import stampLine
from llm.ProjectTools import projectSpecs, projectTools, stampedProjectResult
from llm.Tools import baseInstance, tools, toolSpecs
from llm.Validation import validateCall, validateProjectCall


def systemPrompt(project=False) -> str:
    count = len(baseInstance().stops)
    introduction = "You dispatch a delivery fleet." if project else "You dispatch a delivery robot."
    return (
        f"{introduction} Stops are numbered 1..{count} (humans say 'stop 3'). "
        "Reply with one step per turn, in exactly one of these forms:\n"
        'Thought: <one short sentence>\nAction: {"tool": "<name>", "args": {...}}\n'
        "or, when you have the answer:\nThought: <one short sentence>\nFinal: <answer>\n"
        "Use only the arguments listed in the schema. Available tools (JSON schema):\n"
        + json.dumps(projectSpecs if project else toolSpecs, indent=1)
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


def runDispatcher(
    request: dict,
    generate,
    validate: bool = True,
    maxTurns: int = 6,
    *,
    project=False,
    prompt=None,
    maxErrors=None,
    execute=None,
) -> dict:
    """Run the Thought/Action loop. Each trace step has a kind: parse, unknownTool, invalid,
    badArgs, executed, pending or final. maxErrors stops after that many rejected replies
    (1 means no retry). execute(name, args) replaces the real tools, for example with stubs."""
    available = projectTools if project else tools
    if execute is None:
        execute = stampedProjectResult if project else (lambda name, args: tools[name](**args))
    pending = None
    messages = [
        {"role": "system", "content": prompt if prompt is not None else systemPrompt(project)},
        {"role": "user", "content": request["text"]},
    ]
    counters = emptyCounters()
    trace, results, final = [], [], None
    errors = 0

    def record(kind, thought, action, observation, reply, fixed=None):
        trace.append(
            {
                "kind": kind,
                "thought": thought,
                "action": action,
                "args": fixed,
                "observation": observation,
                "reply": reply,
            }
        )

    for _ in range(maxTurns):
        reply = generate(messages)
        messages.append({"role": "assistant", "content": reply})
        thought, action, answer, error = parseReply(reply)
        if error:
            counters["parseErrors"] += 1
            kind = "parse"
            observation = f"parse error: {error}. Reply with Thought, then Action JSON, or Final."
        elif action is None:
            final = answer
            record("final", thought, None, None, reply)
            break
        elif not isinstance(action["tool"], str) or action["tool"] not in available:
            counters["wrongTool"] += 1
            kind = "unknownTool"
            observation = f"unknown tool {action['tool']!r}; available: {sorted(available)}"
        else:
            name, args = action["tool"], action.get("args", {})
            if project:
                ok, problems, fixed = validateProjectCall(name, args, baseInstance())
            else:
                ok, problems, fixed = (
                    validateCall(name, args, baseInstance()) if validate else (True, [], args)
                )
            if not ok:
                if any("invented" in e for e in problems):
                    counters["inventedArgs"] += 1
                if any("invented" not in e for e in problems):
                    counters["invalidArgs"] += 1
                kind = "invalid"
                observation = "validation failed, the tool was not run: " + "; ".join(problems)
            elif project and name == "reschedule":
                pending = {"tool": name, "args": fixed}
                record("pending", thought, action, "Operator confirmation required", reply, fixed)
                break
            else:
                try:
                    result = execute(name, fixed)
                except (TypeError, ValueError, FileNotFoundError) as err:
                    counters["inventedArgs" if "unexpected keyword" in str(err) else "invalidArgs"] += 1
                    kind = "badArgs"
                    observation = f"bad arguments: {err}"
                else:
                    counters["toolCalls"] += 1
                    results.append({"tool": name, "args": fixed, "result": result})
                    record("executed", thought, action, result, reply, fixed)
                    messages.append({"role": "user", "content": "Observation: " + json.dumps(result)})
                    continue
        record(kind, thought, action, observation, reply)
        messages.append({"role": "user", "content": "Observation: " + observation})
        errors += 1
        if maxErrors is not None and errors >= maxErrors:
            break
    run = {"final": final, "trace": trace, "results": results, **counters}
    if project:
        run.update(pending=pending, needsConfirmation=pending is not None, stamp=stampLine)
    return run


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


def executeProjectAction(name, args, *, confirmed=False):
    """Validate a single structured action, requiring an explicit operator confirmation for repairs."""
    ok, errors, fixed = validateProjectCall(name, args, baseInstance())
    if not ok:
        return {"status": "validationFailed", "errors": errors, "stamp": stampLine}
    if name == "reschedule" and confirmed is not True:
        return {"status": "needsConfirmation", "pending": {"tool": name, "args": fixed}, "stamp": stampLine}
    return stampedProjectResult(name, fixed)
