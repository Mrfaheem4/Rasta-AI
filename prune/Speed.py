"""Time realistic dispatcher calls: cached system prompt, new request, stop after the Action.

    python -m prune.Speed <model.gguf> [--threads 4] [--requests 8] [--server="--spec-type draft-mtp"]

Prints one JSON line per run. Load average, CPU temperature and other busy processes are stored
with every number, because this laptop is limited by heat and memory bandwidth. "replies" is a
hash of all reply texts: runs that must not change the output can be compared at a glance.
"""

import argparse
import hashlib
import json
import os
import subprocess
from pathlib import Path

from llm.Prompt import buildSystemPrompt
from prune.Compare import chat, server, textsFile

replyLimit = 160


def machineState() -> dict:
    temperature = 0
    for zone in Path("/sys/class/thermal").glob("thermal_zone*"):
        if (zone / "type").read_text().strip() == "x86_pkg_temp":
            temperature = int((zone / "temp").read_text()) // 1000
    listing = subprocess.run(["top", "-bn2", "-d1"], capture_output=True, text=True).stdout
    rows = [line.split() for line in listing.rsplit("PID USER", 1)[-1].splitlines()[1:]]
    busy = [f"{row[11]} {row[8]}%" for row in rows if len(row) > 11 and float(row[8]) >= 25]
    return {"load": round(os.getloadavg()[0], 1), "celsius": temperature, "busy": busy}


def measure(gguf: Path, threads: int, count: int, extra: tuple) -> dict:
    texts = [line for line in textsFile.read_text(encoding="utf-8").splitlines() if line]
    texts = texts[:: max(1, len(texts) // count)][:count]
    system = {"role": "system", "content": buildSystemPrompt(project=True)}
    before = machineState()
    calls = []
    with server(gguf, threads, extra) as url:
        for i, text in enumerate(["Hello", *texts]):  # the first call fills the prompt cache
            answer = chat(url, [system, {"role": "user", "content": text}], replyLimit)
            if i == 0:
                first = answer["timings"]
            else:
                calls.append((answer["choices"][0]["message"]["content"], answer["timings"]))
    timings = [timing for _, timing in calls]
    keys = ("prompt_n", "prompt_ms", "predicted_n", "predicted_ms")
    total = {key: sum(t[key] for t in timings) for key in keys}
    drafted = sum(t.get("draft_n", 0) for t in timings)
    accepted = sum(t.get("draft_n_accepted", 0) for t in timings)
    return {
        "model": gguf.name, "threads": threads, "server": " ".join(extra), "calls": len(calls),
        "coldPromptTokens": first["prompt_n"], "coldPrefillTokS": round(first["prompt_per_second"], 1),
        "newPromptTokens": round(total["prompt_n"] / len(calls), 1),
        "prefillTokS": round(1000 * total["prompt_n"] / total["prompt_ms"], 1),
        "replyTokens": round(total["predicted_n"] / len(calls), 1),
        "decodeTokS": round(1000 * total["predicted_n"] / total["predicted_ms"], 1),
        "secondsPerCall": round((total["prompt_ms"] + total["predicted_ms"]) / 1000 / len(calls), 2),
        "draftAccepted": round(accepted / drafted, 2) if drafted else None,
        "replies": hashlib.sha256("|".join(text for text, _ in calls).encode()).hexdigest()[:10],
        "before": before, "after": machineState(),
    }  # fmt: skip


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("gguf", type=Path)
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument("--requests", type=int, default=8)
    parser.add_argument("--server", default="", help="extra llama-server options in one string")
    parser.add_argument("--log", type=Path, help="append the JSON line to this file")
    args = parser.parse_args()
    line = json.dumps(measure(args.gguf, args.threads, args.requests, tuple(args.server.split())))
    print(line)
    if args.log:
        with args.log.open("a", encoding="utf-8") as file:
            file.write(line + "\n")


if __name__ == "__main__":
    main()
