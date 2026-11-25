import argparse

from core.Config import stampLine
from experiments.Plots import llmDispatcher
from experiments.Stamp import printTable, saveFigure, writeCsv
from llm.Dispatcher import runDirect, runDispatcherBatch, scoreRun
from llm.Model import QwenModel
from llm.Requests import requests
from llm.WeightEdit import applyDispatcherEdit, restoreWeights, snapshotWeights

quickIds = {1, 3, 9, 14, 15, 20}


def summarizeMode(modeName: str, reqs: list[dict], runs: list[dict]) -> tuple[tuple, list[tuple]]:
    total = len(reqs)
    successes = 0
    sums = {"toolCalls": 0, "wrongTool": 0, "inventedArgs": 0, "invalidArgs": 0, "parseErrors": 0}
    detailRows = []
    for req, run in zip(reqs, runs, strict=True):
        sc = scoreRun(req, run)
        successes += int(sc["success"])
        for k in sums:
            sums[k] += int(run[k])
        detailRows.append(
            (
                req["id"],
                modeName,
                sc["success"],
                "" if sc["cost"] is None else sc["cost"],
                run["toolCalls"],
                run["wrongTool"],
                run["inventedArgs"],
                run["invalidArgs"],
                run["parseErrors"],
                "; ".join(sc["violations"]),
            )
        )
    summaryRow = (
        modeName,
        total,
        successes,
        100.0 * successes / total,
        sums["toolCalls"],
        sums["wrongTool"],
        sums["inventedArgs"],
        sums["invalidArgs"],
        sums["parseErrors"],
    )
    return summaryRow, detailRows


def evaluateAll(reqs: list[dict]):
    model = QwenModel(maxNewTokens=112)
    baseSnapshot = snapshotWeights(model)
    summaryRows, detailRows = [], []

    directRuns = [runDirect(req) for req in reqs]
    sRow, dRows = summarizeMode("Direct planner", reqs, directRuns)
    summaryRows.append(sRow)
    detailRows.extend(dRows)

    for label, validate in [("Qwen base (unval)", False), ("Qwen base + val", True)]:
        runs = runDispatcherBatch(reqs, model.generateBatch, validate=validate, maxTurns=2)
        sRow, dRows = summarizeMode(label, reqs, runs)
        summaryRows.append(sRow)
        detailRows.extend(dRows)

    editInfo = applyDispatcherEdit(model)
    for label, validate in [("Qwen WSP (unval)", False), ("Qwen WSP + val", True)]:
        runs = runDispatcherBatch(reqs, model.generateBatch, validate=validate, maxTurns=2)
        sRow, dRows = summarizeMode(label, reqs, runs)
        summaryRows.append(sRow)
        detailRows.extend(dRows)

    restoreWeights(model, baseSnapshot)
    return summaryRows, detailRows, editInfo


def main(quick: bool = False):
    print(stampLine)
    reqs = [r for r in requests if r["id"] in quickIds] if quick else list(requests)
    summaryRows, detailRows, editInfo = evaluateAll(reqs)

    summaryHeader = [
        "mode",
        "requests",
        "successes",
        "successRatePct",
        "toolCalls",
        "wrongTool",
        "inventedArgs",
        "invalidArgs",
        "parseErrors",
    ]
    printTable(f"1) LLM dispatcher evaluation ({len(reqs)} requests)", summaryHeader, summaryRows)
    writeCsv("llm_summary.csv", summaryHeader, summaryRows)

    detailHeader = [
        "id",
        "mode",
        "success",
        "cost",
        "toolCalls",
        "wrongTool",
        "inventedArgs",
        "invalidArgs",
        "parseErrors",
        "violations",
    ]
    writeCsv("llm_requests.csv", detailHeader, detailRows)

    editHeader = ["layer", "rambleAlign", "stuffAlign", "algoAlign", "edited", "relFrobPct"]
    editRows = [r for r in editInfo["layerRows"] if r[4] or abs(r[1]) > 0.05 or abs(r[2]) > 0.05]
    printTable(
        f"2) Weight-space edit: layers {editInfo['editedLayers']}, "
        f"{editInfo['changedWeights']:,} params ({editInfo['changedPct']:.3f}%), "
        f"mean relFrob {editInfo['meanRelFrobPct']:.2f}%",
        editHeader,
        editRows,
    )
    writeCsv("llm_weight_edit.csv", editHeader, editInfo["layerRows"])

    figPath = saveFigure(llmDispatcher(), "llm_dispatcher.png")
    print(f"saved {figPath}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--quick", action="store_true", help="run 6 representative prompts instead of all 20")
    main(quick=parser.parse_args().quick)
