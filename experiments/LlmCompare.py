"""Compare two or more dispatcher runs case by case: accuracy, flips and whole-prompt timing.

Example:
  python -m experiments.LlmCompare ref=llm_checkpoint_llama_a.jsonl pruned=llm_checkpoint_llama_b.jsonl
The first run is the reference. Tool time is the whole case time minus the model's generate time."""

import json
import statistics
import sys

from core.Config import stampLine
from core.Output import outputDirectory
from experiments.Stamp import printTable, writeCsv
from experiments.Stats import wilson

limitSeconds = 20.0


def load(name):
    records = {}
    for line in (outputDirectory.get() / name).read_text(encoding="utf-8").splitlines():
        record = json.loads(line)
        records[record["caseId"]] = record
    return records


def summarise(label, records, ids):
    chosen = [records[i] for i in ids]
    passed = sum(r["score"]["passed"] for r in chosen)
    low, high = wilson(passed, len(chosen))
    seconds = [r["seconds"] for r in chosen]
    model = [r["generateSeconds"] for r in chosen]
    unsafe = sum(any(i["type"] == "unsafeCall" for i in r["score"]["issues"]) for r in chosen)
    return (
        label,
        len(chosen),
        passed,
        passed / len(chosen),
        low,
        high,
        sum(r["score"]["passedStrict"] for r in chosen),
        unsafe,
        statistics.median(seconds),
        max(seconds),
        sum(s <= limitSeconds for s in seconds),
        statistics.mean(model),
        statistics.mean(s - m for s, m in zip(seconds, model, strict=True)),
    )


def main(pairs):
    runs = {label: load(name) for label, name in pairs}
    ids = sorted(set.intersection(*(set(run) for run in runs.values())))
    header = [
        "run", "cases", "passed", "passRate", "ci95Low", "ci95High", "strictPassed", "unsafeCalls",
        "medianSeconds", "slowestSeconds", "within20s", "meanModelSeconds", "meanToolSeconds",
    ]  # fmt: skip
    rows = [summarise(label, run, ids) for label, run in runs.items()]
    printTable("Run comparison (same cases)", header, rows)
    writeCsv("llm_compare.csv", header, rows)
    labels = list(runs)
    flips = []
    for other in labels[1:]:
        for caseId in ids:
            before = runs[labels[0]][caseId]["score"]["passed"]
            after = runs[other][caseId]["score"]["passed"]
            if before != after:
                flips.append((other, caseId, "lost" if before else "gained"))
    printTable("Flipped cases against the first run", ["run", "caseId", "direction"], flips)
    writeCsv("llm_compare_flips.csv", ["run", "caseId", "direction"], flips)


if __name__ == "__main__":
    print(stampLine, flush=True)
    main([tuple(argument.split("=", 1)) for argument in sys.argv[1:]])
