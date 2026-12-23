"""Run one tagged case through prompt -> backend -> parse -> validate -> execute -> score."""

import json
from pathlib import Path
from time import perf_counter

from core.Config import stampLine
from core.Output import outputDirectory
from llm.Dispatcher import runDispatcher
from llm.ProjectTools import stampedProjectResult
from llm.Prompt import buildSystemPrompt
from llm.Scoring import scoreCase
from llm.Tools import tools

toolModes = ("real", "stub")


def riskDataReady() -> bool:
    return (outputDirectory.get() / "bn_runs.csv").is_file()


def needsRiskData(name, args) -> bool:
    return name == "query_risk" or (name == "plan_route" and args.get("riskSlot") is not None)


def stubResult(name, args, note="stub"):
    return {"tool": name, "args": args, "note": note, "stamp": stampLine}


def makeExecutor(project: bool, mode: str = "real"):
    """Return execute(name, args). Real tools that need the Bayes-net trip data fall back to a
    marked stub when outputs/bn_runs.csv is missing (run experiments.RiskExperiments first)."""
    if mode not in toolModes:
        raise ValueError(f"unknown tool mode {mode!r}; choose one of {toolModes}")
    if mode == "stub":
        return stubResult

    def execute(name, args):
        if project and needsRiskData(name, args) and not riskDataReady():
            return stubResult(name, args, "stub: bn_runs.csv missing")
        return stampedProjectResult(name, args) if project else tools[name](**args)

    return execute


class TimedBackend:
    """Wrap a backend to count calls and time them."""

    def __init__(self, backend):
        self.backend = backend
        self.calls = 0
        self.seconds = 0.0

    def __call__(self, messages):
        start = perf_counter()
        try:
            return self.backend.generate(messages)
        finally:
            self.calls += 1
            self.seconds += perf_counter() - start


def runCase(
    case, backend, *, retry=False, toolMode="real", trapMode="lenient", examples=True, maxTurns=6, style="v1"
) -> dict:
    timed = TimedBackend(backend)
    start = perf_counter()
    run = runDispatcher(
        {"text": case.text},
        timed,
        maxTurns=maxTurns,
        project=case.project,
        prompt=buildSystemPrompt(case.project, examples, style),
        maxErrors=2 if retry else 1,
        execute=makeExecutor(case.project, toolMode),
    )
    elapsed = perf_counter() - start
    score = scoreCase(case, run, checkResults=toolMode == "real", trapMode=trapMode)
    return {
        "case": case,
        "backend": getattr(backend, "name", type(backend).__name__),
        "run": run,
        "score": score,
        "seconds": elapsed,
        "generateCalls": timed.calls,
        "generateSeconds": timed.seconds,
        "retry": retry,
        "toolMode": toolMode,
    }


def loadCheckpoint(path: Path, cases) -> dict:
    """Records saved by an earlier run of the same cases, keyed by case id."""
    byId = {case.id: case for case in cases}
    saved = {}
    if path.is_file():
        for line in path.read_text(encoding="utf-8").splitlines():
            try:
                record = json.loads(line)
            except ValueError:
                continue  # a half-written last line after a crash: that case is simply run again
            if record.get("caseId") in byId:
                record["case"] = byId[record["caseId"]]
                saved[record["caseId"]] = record
    return saved


def runCases(
    cases,
    backend,
    *,
    retry=False,
    toolMode="real",
    trapMode="lenient",
    examples=True,
    style="v1",
    log=print,
    checkpoint: Path | None = None,
) -> list[dict]:
    """Run every case. With a checkpoint file each finished case is appended to it as one JSON
    line, and cases already in the file are loaded instead of run again (resume after a stop)."""
    saved = loadCheckpoint(checkpoint, cases) if checkpoint is not None else {}
    records = []
    for case in cases:
        if case.id in saved:
            records.append(saved[case.id])
            log(f"{saved[case.id]['backend']} {case.id}: resumed from checkpoint")
            continue
        record = runCase(
            case, backend, retry=retry, toolMode=toolMode, trapMode=trapMode, examples=examples, style=style
        )
        score = record["score"]
        status = "passed" if score["passed"] else "failed"
        kinds = ",".join(sorted({issue["type"] for issue in score["issues"]}))
        suffix = f" {kinds}" if kinds else ""
        log(f"{record['backend']} {case.id}: {status} ({record['seconds']:.1f}s){suffix}")
        records.append(record)
        if checkpoint is not None:
            checkpoint.parent.mkdir(parents=True, exist_ok=True)
            line = {key: value for key, value in record.items() if key != "case"}
            with checkpoint.open("a", encoding="utf-8") as handle:
                handle.write(json.dumps({"caseId": case.id, **line}, default=str) + "\n")
    return records
