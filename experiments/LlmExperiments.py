import argparse
import json
from collections import defaultdict
from pathlib import Path
from time import perf_counter

from core.Config import stampLine
from experiments.DispatchToolExperiments import passed
from experiments.Stamp import printTable, writeCsv
from experiments.Stats import wilson
from llm.Dispatcher import runDispatcher, scoreRun
from llm.Model import QwenModel, hasModelWeights, modelDirectory
from llm.Requests import projectRequests, requests
from llm.WeightEdit import deriveEdit, projectedWeights

alphaGrid = (0.25, 0.5, 1.0)
tuningIds = frozenset(request["id"] for request in requests[::2])

failureTypes = ("wrongTool", "inventedValue", "invalidArg", "noCall", "unsafeExecution", "wrongResult")


def requestCases(quick):
    for request in requests[:3] if quick else requests:
        yield "oel", request, None
    for caseId, text, tool, args, check in projectRequests:
        if not quick or caseId in {1, 6, 8, 11, 12, 13}:
            yield "project", {"id": caseId, "text": text, "expected": {"tool": tool, "args": args}}, check


def assessRun(request, run, check):
    expected = request["expected"]
    tool, args = expected["tool"], expected["args"]
    actions = [step for step in run["trace"] if step["action"] is not None]
    violations = []
    matchedTrap = False
    trap = check is not None and check.startswith("invalid_")
    for step in actions:
        action, observation = step["action"], step["observation"]
        actualArgs = action.get("args", {})
        validation = isinstance(observation, str) and observation.startswith("validation failed")
        reason = observation.partition(": ")[2] if validation else ""
        # Invalid inputs in the fixture are deliberate. Count a matching validation catch as a pass.
        if (
            trap
            and action["tool"] == tool
            and actualArgs == args
            and any(error.startswith(check + ":") for error in reason.split("; "))
        ):
            matchedTrap = True
        elif (trap or tool is None) and (
            isinstance(observation, dict) or observation == "Operator confirmation required"
        ):
            violations.append(("unsafeExecution", action, reason))
        elif tool is not None and action["tool"] != tool:
            violations.append(("wrongTool", action, reason))
        elif validation or (isinstance(observation, str) and observation.startswith("bad arguments:")):
            failure = "inventedValue" if "invented" in str(observation) else "invalidArg"
            violations.append((failure, action, reason or observation))
        elif tool is not None and any(actualArgs.get(key) != value for key, value in args.items()):
            violations.append(("inventedValue", action, "arguments differ from the requested values"))

    if violations:
        return violations
    if trap:
        ok = matchedTrap
    elif tool is None:
        ok = bool(run["final"])
    elif check == "repair":
        ok = run["pending"] == {"tool": tool, "args": args} and not run["results"]
    elif check is not None:
        ok = any(
            result["tool"] == tool and passed(check, result["result"], args) for result in run["results"]
        )
    else:
        ok = scoreRun(request, run)["success"]
    if ok:
        return []
    return [("wrongResult", actions[-1]["action"], "")] if actions else [("noCall", None, "")]


def evaluate(generators, quick=False):
    failures, groups = [], defaultdict(list)
    for variant, generate in generators:
        for suite, request, check in requestCases(quick):
            start = perf_counter()
            run = runDispatcher(request, generate, project=suite == "project")
            elapsed = perf_counter() - start
            issues = assessRun(request, run, check)
            status = "failed" if issues else "passed"
            print(f"{variant} {suite} {request['id']}: {status} ({elapsed:.1f}s)", flush=True)
            kinds = {failure for failure, _, _ in issues}
            caught = any(str(step["observation"]).startswith("validation failed") for step in run["trace"])
            expected = request["expected"]
            case = (kinds, elapsed, caught)
            for group in ("all", expected["tool"] or "refusal"):
                groups[variant, suite, group].append(case)
            if suite == "oel" and not quick and request["id"] not in tuningIds:
                groups[variant, "oelHeldOut", "all"].append(case)
            if issues:
                failures.append(
                    (
                        variant,
                        suite,
                        request["id"],
                        request["text"],
                        json.dumps(expected, sort_keys=True),
                        json.dumps([action for _, action, _ in issues], sort_keys=True),
                        "; ".join(sorted(kinds)),
                        "; ".join(dict.fromkeys(reason for _, _, reason in issues if reason)),
                    )
                )

        del generate

    summary = []
    for key, cases in groups.items():
        n = len(cases)
        successes = sum(not kinds for kinds, _, _ in cases)
        low, high = wilson(successes, n)
        summary.append(
            (
                *key,
                n,
                successes,
                successes / n,
                low,
                high,
                *(sum(kind in kinds for kinds, _, _ in cases) for kind in failureTypes),
                sum(caught for _, _, caught in cases),
                sum(elapsed for _, elapsed, _ in cases) / n,
            )
        )
    header = [
        "variant",
        "suite",
        "tool",
        "requests",
        "passed",
        "passRate",
        "ci95Low",
        "ci95High",
        *failureTypes,
        "validationCatches",
        "meanSeconds",
    ]
    suffix = "_quick" if quick else ""
    printTable("Dispatcher evaluation", header, summary)
    writeCsv(f"llm_summary{suffix}.csv", header, summary)
    writeCsv(
        f"llm_failures{suffix}.csv",
        ["variant", "suite", "requestId", "request", "expected", "actual", "failureType", "validationReason"],
        failures,
    )


def tuneEdit(model, weight, direction, quick=False):
    rows = []
    # Use only the fixed tuning half. Reserve the other OEL requests and all project cases.
    tuning = [request for request in requests if request["id"] in tuningIds]
    if quick:
        tuning = tuning[:2]
    for alpha in (0.0, *alphaGrid):
        print(f"Tuning alpha {alpha:g} on {len(tuning)} OEL cases", flush=True)
        with projectedWeights(model.torch, weight, direction, alpha):
            successes = sum(
                not assessRun(request, runDispatcher(request, model.generate), None) for request in tuning
            )
        rows.append((alpha, successes, len(tuning)))
    header = ["alpha", "passed", "requests"]
    printTable("Qwen weight edit tuning", header, rows)
    writeCsv("llm_edit_tuning_quick.csv" if quick else "llm_edit_tuning.csv", header, rows)
    # Choose the lowest nonzero alpha on a tie. Alpha zero is the tuning baseline.
    return max(rows[1:], key=lambda row: row[1])[0]


def main(quick=False, noLlm=False, editedModel=None, weightEdit=False):
    print(stampLine, flush=True)
    if noLlm or not hasModelWeights(modelDirectory()):
        print("Skipping dispatcher evaluation: model disabled or local weights unavailable.")
        return

    def variants():
        base = QwenModel()
        print(f"Model {base.source.name} on {base.device} using {base.model.dtype}", flush=True)
        yield "base", base.generate
        if weightEdit:
            index, weight, direction = deriveEdit(base)
            alpha = tuneEdit(base, weight, direction, quick)
            metadata = [(index, direction.numel(), alpha)]
            header = ["layer", "hiddenSize", "alpha"]
            printTable("Qwen weight edit selected", header, metadata)
            writeCsv("llm_edit_selected_quick.csv" if quick else "llm_edit_selected.csv", header, metadata)
            with projectedWeights(base.torch, weight, direction, alpha):
                yield "edited", base.generate
        elif editedModel is not None:
            del base
            yield "edited", QwenModel(source=editedModel).generate

    evaluate(variants(), quick)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Evaluate the local dispatcher on OEL and project requests.")
    parser.add_argument("--quick", action="store_true")
    parser.add_argument("--no-llm", action="store_true")
    edit = parser.add_mutually_exclusive_group()
    edit.add_argument("--edited-model", type=Path, help="local directory containing the edited checkpoint")
    edit.add_argument("--weight-edit", action="store_true", help="tune and apply the edit in memory")
    args = parser.parse_args()
    main(args.quick, args.no_llm, args.edited_model, args.weight_edit)
