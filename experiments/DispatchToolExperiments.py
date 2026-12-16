import json

from core.Config import stampLine
from experiments.Stamp import printTable, writeCsv
from llm.Dispatcher import executeProjectAction, runDispatcher
from llm.Requests import projectRequests


def passed(check, result, args):
    if check.startswith("invalid_"):
        return result.get("status") == "validationFailed" and any(
            error.startswith(check + ":") for error in result["errors"]
        )
    if check == "order":
        return result.get("orderRespected") is True
    if check == "budget":
        return result.get("withinBudget") is False
    if check == "route":
        return result.get("found") is True
    if check == "simulation":
        return result.get("disrupted") is args.get("disrupted", False) and "onTimeRate" in result["metrics"]
    if check == "risk":
        return result.get("region") == args["region"] and 0 <= result["delayProbability"] <= 1
    return result.get("status") == "proposed" and bool(result.get("assignments") or result.get("deferred"))


def main(quick=False):
    rows = []
    selected = (
        [row for row in projectRequests if row[0] in {1, 6, 8, 11, 12, 13}] if quick else projectRequests
    )
    for requestId, text, tool, args, check in selected:
        confirmation = None
        if check == "repair":
            action = json.dumps({"tool": tool, "args": args})

            def generate(_messages, reply=action):
                return "Thought: Repair the schedule.\nAction: " + reply

            run = runDispatcher({"text": text}, generate, project=True, validate=False)
            assert run["needsConfirmation"] and not run["results"]
            pending = run["pending"]
            confirmation = pending == {"tool": tool, "args": args}
            result = executeProjectAction(pending["tool"], pending["args"], confirmed=True)
        else:
            result = executeProjectAction(tool, args)
        ok = result.get("stamp") == stampLine and passed(check, result, args) and confirmation is not False
        rows.append((requestId, tool, check, ok, result.get("status", "completed")))
    header = ["id", "tool", "check", "passed", "status"]
    printTable("Project dispatcher direct baseline", header, rows)
    writeCsv(
        "project_dispatch_baseline_quick.csv" if quick else "project_dispatch_baseline.csv", header, rows
    )
    if not all(row[3] for row in rows):
        raise RuntimeError("One or more project tool checks failed")


if __name__ == "__main__":
    main()
