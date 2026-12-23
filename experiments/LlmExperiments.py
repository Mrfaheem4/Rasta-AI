"""E3 dispatcher evaluation: run the tagged request sets through a backend and log every failure.

Examples:
  python -m experiments.LlmExperiments --backend fake --retry
  python -m experiments.LlmExperiments --backend direct --requests oel
  python -m experiments.LlmExperiments --backend qwen --requests all --retry
  python -m experiments.LlmExperiments --backend qwen --weight-edit
  python -m experiments.LlmExperiments --backend gemini --retry --prompt v5 --budget 12 --resume
"""

import argparse
import sys
from pathlib import Path

from core.Config import stampLine
from core.Output import outputDirectory
from experiments.Stamp import printTable, writeCsv
from llm.Backends import backendNames, makeBackend
from llm.Cases import buildCases, suiteNames
from llm.Gemini import GeminiError, checkModel, defaultModel
from llm.Model import ModelUnavailableError, QwenModel, ensureReady, readinessProblems
from llm.Pipeline import runCases, toolModes
from llm.Prompt import promptStyles
from llm.Scoring import caseRows, failureRows, summaryRows, trapModes
from llm.WeightEdit import alphaSweep, deriveEdit, projectedWeights, tuningSplit

quickLimit = 3


def outputSuffix(backend, quick, tag=""):
    return (
        ("" if backend == "qwen" else f"_{backend}")
        + (f"_{tag}" if tag else "")
        + ("_quick" if quick else "")
    )


def labelled(records, label):
    for record in records:
        record["backend"] = label
    return records


def variants(backend, cases, editedModel, weightEdit, options, suffix, grammar=False, **remote):
    """Yield (label, backend object) pairs. The weight edit is tuned on the tuning split only."""
    base = makeBackend(backend, cases, grammar=grammar, **remote)
    if backend != "qwen":
        yield backend, base
        return
    print(f"Model {base.source.name} on {base.device} using {base.model.dtype}", flush=True)
    yield "qwen", base
    if weightEdit:
        index, weight, direction = deriveEdit(base)
        tuning, _ = tuningSplit(cases)

        def evaluate(alpha):
            print(f"Tuning alpha {alpha:g} on {len(tuning)} cases", flush=True)
            with projectedWeights(weight, direction, alpha, owner=base):
                records = runCases(tuning, base, log=lambda _: None, **options)
            return sum(record["score"]["passed"] for record in records), len(tuning)

        rows, alpha = alphaSweep(evaluate)
        header = ["alpha", "passed", "cases"]
        printTable("Weight edit alpha sweep (tuning split)", header, rows)
        writeCsv(f"llm_edit_sweep{suffix}.csv", header, rows)
        selected = [(index, direction.numel(), alpha)]
        header = ["layer", "hiddenSize", "alpha"]
        printTable("Weight edit selected", header, selected)
        writeCsv(f"llm_edit_selected{suffix}.csv", header, selected)
        with projectedWeights(weight, direction, alpha, owner=base):
            yield "qwen-edited", base
    elif editedModel is not None:
        del base
        yield "qwen-edited", QwenModel(source=editedModel)


def evaluate(
    backend="fake",
    selection="all",
    *,
    quick=False,
    retry=False,
    limit=None,
    trapMode="lenient",
    toolMode="real",
    editedModel=None,
    weightEdit=False,
    tag="",
    resume=False,
    caseIds=None,
    style="v1",
    budget=None,
    grammar=False,
    grounded=False,
    oneSimulate=False,
    geminiModel=None,
    perMinute=8.0,
):
    remote = {}
    if backend == "qwen":
        ensureReady()
    if backend == "gemini":  # the model is part of the file names, so --resume never mixes two models
        model = checkModel(geminiModel or defaultModel)
        tag = f"{model}-{tag}" if tag else model
        remote = {"geminiModel": model, "perMinute": perMinute}
    cases = buildCases(selection, limit if limit is not None else (quickLimit if quick else None))
    if caseIds:
        cases = [case for case in cases if case.id in caseIds]
    suffix = outputSuffix(backend, quick, tag)
    checkpoint = outputDirectory.get() / f"llm_checkpoint{suffix}.jsonl" if backend != "fake" else None
    if checkpoint is not None and not resume:
        checkpoint.unlink(missing_ok=True)
    options = {
        "retry": retry,
        "toolMode": toolMode,
        "trapMode": trapMode,
        "style": style,
        "budgetSeconds": budget,
        "grounded": grounded,
        "singleCall": ("simulate",) if oneSimulate else (),
    }
    print(f"{len(cases)} cases, backend {backend}, retry {retry}, traps {trapMode}, tools {toolMode}")
    records = []
    for label, model in variants(backend, cases, editedModel, weightEdit, options, suffix, grammar, **remote):
        records += labelled(
            runCases(
                cases, model, log=lambda line: print(line, flush=True), checkpoint=checkpoint, **options
            ),
            f"{label}-{tag}" if tag else label,
        )

    splits = None
    if weightEdit:
        tuning, _ = tuningSplit(cases)
        splits = {case.id: "tuning" for case in tuning}
    header, rows = summaryRows(records, trapMode, splits)
    printTable("Dispatcher evaluation", header, [row for row in rows if row[2] in ("all", "split")])
    writeCsv(f"llm_summary{suffix}.csv", header, rows)
    writeCsv(f"llm_failures{suffix}.csv", *failureRows(records))
    writeCsv(f"llm_cases{suffix}.csv", *caseRows(records))
    return records


def main(quick=False, noLlm=False, backend="auto", **options):
    """RunAll entry point. backend 'auto' runs Qwen when it is ready and skips otherwise."""
    print(stampLine, flush=True)
    if noLlm:
        print("Skipping dispatcher evaluation: --no-llm.")
        return None
    if backend == "auto":
        problems = readinessProblems()
        if problems:
            print("Skipping dispatcher evaluation: " + "; ".join(problems))
            return None
        backend = "qwen"
    return evaluate(backend, quick=quick, **options)


def parseArgs(argv=None):
    parser = argparse.ArgumentParser(description="Evaluate the dispatcher on the tagged request sets.")
    parser.add_argument("--backend", choices=backendNames, default="fake")
    parser.add_argument("--requests", choices=("all", *suiteNames), default="all")
    parser.add_argument("--retry", action="store_true", help="allow one retry after a rejected reply")
    parser.add_argument("--limit", type=int, help="keep the first N cases of each request set")
    parser.add_argument("--traps", choices=trapModes, default="lenient", help="trap scoring for passRate")
    parser.add_argument("--tools", choices=toolModes, default="real", help="run real tools or stubs")
    parser.add_argument("--prompt", choices=promptStyles, default="v1", help="system prompt style")
    parser.add_argument("--budget", type=float, help="no new model call after this many seconds per case")
    parser.add_argument(
        "--grammar", action="store_true", help="llama backend: constrain replies with a GBNF grammar"
    )
    parser.add_argument(
        "--ground", action="store_true", help="refuse integer values the request never mentions"
    )
    parser.add_argument("--one-simulate", action="store_true", help="a second simulate call is refused")
    parser.add_argument("--gemini-model", help=f"gemini backend: model name (default {defaultModel})")
    parser.add_argument("--rpm", type=float, default=8.0, help="gemini backend: requests per minute")
    parser.add_argument("--tag", default="", help="label for this run, added to the output file names")
    parser.add_argument("--resume", action="store_true", help="continue from the run's checkpoint file")
    parser.add_argument("--cases", help="comma-separated case ids to run (a subset)")
    parser.add_argument("--quick", action="store_true", help=f"first {quickLimit} cases of each set")
    edit = parser.add_mutually_exclusive_group()
    edit.add_argument("--edited-model", type=Path, help="local directory with an edited checkpoint")
    edit.add_argument("--weight-edit", action="store_true", help="tune and apply the edit in memory")
    args = parser.parse_args(argv)
    if (args.weight_edit or args.edited_model) and args.backend != "qwen":
        parser.error("--weight-edit and --edited-model need --backend qwen")
    if args.rpm <= 0:
        parser.error("--rpm must be positive")
    return args


if __name__ == "__main__":
    arguments = parseArgs()
    print(stampLine, flush=True)
    try:
        evaluate(
            arguments.backend,
            arguments.requests,
            quick=arguments.quick,
            retry=arguments.retry,
            limit=arguments.limit,
            trapMode=arguments.traps,
            toolMode=arguments.tools,
            editedModel=arguments.edited_model,
            weightEdit=arguments.weight_edit,
            tag=arguments.tag,
            style=arguments.prompt,
            budget=arguments.budget,
            grammar=arguments.grammar,
            grounded=arguments.ground,
            oneSimulate=arguments.one_simulate,
            geminiModel=arguments.gemini_model,
            perMinute=arguments.rpm,
            resume=arguments.resume,
            caseIds=set(arguments.cases.split(",")) if arguments.cases else None,
        )
    except ModelUnavailableError as error:
        print(error, file=sys.stderr)
        sys.exit(2)
    except GeminiError as error:
        print(f"Stopped: {error.reason}", file=sys.stderr)
        print("Finished cases are saved. Run the same command with --resume to continue.", file=sys.stderr)
        sys.exit(3)
