"""Reproduce the available experiment tables and figures."""

import argparse
import ast
import importlib
import importlib.util
import inspect
import time
import traceback
from pathlib import Path

from PIL import Image

from core.Config import stampLine
from core.Instance import Instance
from core.Output import collectOutputs, defaultOutput
from experiments.Stamp import printTable, writeCsv

modules = [
    "experiments.WorldExperiments",
    "experiments.RouteExperiments",
    "experiments.ScenarioExperiments",
    "experiments.GameExperiments",
    "experiments.CspExperiments",
    "experiments.MinConflictsExperiments",
    "experiments.RiskExperiments",
    "experiments.BnExperiments",
    "experiments.FleetExperiments",
    "experiments.ConfigExperiments",
    "experiments.DispatchToolExperiments",
    "experiments.LlmExperiments",
    "experiments.Plots",
]
# Short names for --only, and the modules whose output files each one reads.
shortNames = {name.split(".")[1].removesuffix("Experiments").lower(): name for name in modules}
needs = {
    "bn": ("risk",),
    "config": ("risk",),
    "dispatchtool": ("risk",),
    "llm": ("risk",),
    "plots": ("route",),
}


def runModule(name, quick, instance, backend="auto"):
    main = importlib.import_module(name).main
    parameters = inspect.signature(main).parameters
    options = {"quick": quick, "instance": instance, "backend": backend}
    main(**{name: value for name, value in options.items() if name in parameters})


def selectModules(names):
    """Modules to run for --only, in the normal order and with the modules they depend on."""
    if not names:
        return modules
    chosen = {*names, *(needed for name in names for needed in needs.get(name, ()))}
    return [module for name, module in shortNames.items() if name in chosen]


def readOverrides(items):
    overrides = {}
    for item in items:
        key, separator, raw = item.partition("=")
        if not separator or not key or not raw or key in {"grid", "instanceId", "project"}:
            raise ValueError(f"expected a configurable field with a value: {item!r}")
        try:
            overrides[key] = ast.literal_eval(raw)
        except (SyntaxError, ValueError):
            overrides[key] = raw
    instance = Instance.load(**overrides)
    instance.project.check()
    return instance


def unstamped(files):
    missing = []
    for path in sorted(files):
        if path.suffix == ".csv":
            with path.open(encoding="utf-8") as stream:
                present = stream.readline().strip() == f"# {stampLine}"
        elif path.suffix == ".png":
            with Image.open(path) as image:
                present = image.info.get("Description") == stampLine
        else:
            continue
        if not present:
            missing.append(path.name)
    return missing


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--quick", action="store_true", help="run reduced workloads in outputs/quick")
    llm = parser.add_mutually_exclusive_group()
    llm.add_argument("--no-llm", action="store_true", help="skip the optional model evaluation")
    llm.add_argument(
        "--llm-fake", action="store_true", help="run the dispatcher pipeline with the scripted fake backend"
    )
    parser.add_argument(
        "--set", action="append", default=[], metavar="FIELD=VALUE", help="override an instance field"
    )
    parser.add_argument(
        "--only",
        nargs="+",
        choices=shortNames,
        metavar="MODULE",
        help="run only these modules and the ones they need: " + ", ".join(shortNames),
    )
    parser.add_argument("--output-dir", type=Path, help="write this run's artifacts to this directory")
    args = parser.parse_args()
    try:
        instance = readOverrides(args.set)
    except (TypeError, ValueError) as error:
        parser.error(str(error))

    directory = args.output_dir or (defaultOutput / "quick" if args.quick else defaultOutput)
    print(stampLine)
    print(f"Output directory: {directory}")
    summary = []
    with collectOutputs(directory):
        writeCsv(
            "run_instance.csv",
            ["instance", "mode", "riskLambda", "fleetSize", "disruptions"],
            [
                (
                    instance.instanceId,
                    "quick" if args.quick else "full",
                    instance.project.riskLambda,
                    instance.project.fleetSize,
                    instance.project.disruptions,
                )
            ],
        )

        for name in selectModules(args.only):
            if name == "experiments.LlmExperiments" and args.no_llm:
                print(f"[skip] {name}: --no-llm")
                summary.append((name, "skipped by request", 0.0))
                continue
            if importlib.util.find_spec(name) is None:
                print(f"[skip] {name}: module unavailable on this branch")
                summary.append((name, "unavailable", 0.0))
                continue
            print(f"\n[run] {name}")
            started = time.perf_counter()
            try:
                with collectOutputs(directory) as files:
                    runModule(name, args.quick, instance, "fake" if args.llm_fake else "auto")
                    missing = unstamped(files)
                if missing:
                    raise ValueError("missing group stamp: " + ", ".join(missing))
                status = "ok"
            except Exception:
                traceback.print_exc()
                status = "FAILED"
            summary.append((name, status, time.perf_counter() - started))
        header = ["module", "status", "seconds"]
        printTable("RunAll summary", header, summary)
        writeCsv("run_summary.csv", header, summary)
    return int(any(status == "FAILED" for _, status, _ in summary))


if __name__ == "__main__":
    raise SystemExit(main())
