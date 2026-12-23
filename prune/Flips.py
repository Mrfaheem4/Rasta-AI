"""Compare a pruned model with the unpruned one, case by case, on the tester's checkpoint files.

    python -m prune.Flips <base checkpoint.jsonl> <pruned checkpoint.jsonl>

Prints totals, results per tool, the cases gained and lost, unsafe calls, and where the time went.
"""

import argparse
import json
import statistics
from collections import Counter
from pathlib import Path

from llm.Cases import buildCases


def load(path: Path) -> dict[str, dict]:
    records = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]
    return {record["caseId"]: record for record in records}


def toolOf(case) -> str:
    return case.calls[0].tool if case.calls else "refusal or question"


def sameReplies(old: dict, new: dict) -> bool:
    return [s["reply"] for s in old["run"]["trace"]] == [s["reply"] for s in new["run"]["trace"]]


def describeTimes(records: list[dict]) -> str:
    seconds = [record["seconds"] for record in records]
    tool = [record["seconds"] - record["generateSeconds"] for record in records]
    parts = {"reading": [r.get("promptSeconds", 0) for r in records],
             "decoding": [r.get("decodeSeconds", 0) for r in records], "tool": tool}  # fmt: skip
    split = ", ".join(f"{name} {statistics.median(v):.1f}/{max(v):.1f}" for name, v in parts.items())
    return (f"median {statistics.median(seconds):.1f} s, slowest {max(seconds):.1f} s, "
            f"over 20 s: {sum(s > 20 for s in seconds)}, time check used: "
            f"{sum(bool(r.get('budgetHit')) for r in records)}; median/max {split}")  # fmt: skip


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("base", type=Path)
    parser.add_argument("pruned", type=Path)
    args = parser.parse_args()
    base, pruned = load(args.base), load(args.pruned)
    cases = [case for case in buildCases() if case.id in base and case.id in pruned]
    print(f"{len(cases)} shared cases")
    for name, records in (("unpruned", base), ("pruned", pruned)):
        chosen = [records[case.id] for case in cases]
        passed = Counter(toolOf(case) for case in cases if records[case.id]["score"]["passed"])
        unsafe = [r["caseId"] for r in chosen if any(i["type"] == "unsafeCall" for i in r["score"]["issues"])]
        print(f"\n{name}: {sum(passed.values())} passed, unsafe calls: {unsafe or 'none'}")
        for tool, total in sorted(Counter(map(toolOf, cases)).items()):
            print(f"  {tool}: {passed[tool]} of {total}")
        print("  " + describeTimes(chosen))
    result = {
        case.id: (base[case.id]["score"]["passed"], pruned[case.id]["score"]["passed"]) for case in cases
    }
    print("\nlost:", [i for i, pair in result.items() if pair == (True, False)] or "none")
    print("gained:", [i for i, pair in result.items() if pair == (False, True)] or "none")
    same = sum(sameReplies(base[case.id], pruned[case.id]) for case in cases)
    print(f"word-for-word identical runs: {same} of {len(cases)}")


if __name__ == "__main__":
    main()
