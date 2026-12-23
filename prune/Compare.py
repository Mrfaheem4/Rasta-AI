"""Check that a pruned GGUF behaves like the unpruned one at the same quantisation.

    python -m prune.Compare tokens  <base.gguf> <pruned.gguf>   token ids of prompts and all 73 cases
    python -m prune.Compare replies <base.gguf> <pruned.gguf>   greedy replies and scores on Texts.txt

The 73 cases are used only for the yes/no question "does any of them need a removed token?".
"""

import argparse
import json
import os
import socket
import subprocess
import time
import urllib.request
from contextlib import contextmanager
from pathlib import Path

from llm.Cases import buildCases
from llm.Prompt import buildSystemPrompt
from prune.PruneVocab import readKeep

textsFile = Path(__file__).parent / "Texts.txt"
observation = 'Observation: {"ok": true, "cost": 214.0, "steps": 61, "late": 0}'
maxTokens = 110
# Where the dispatcher stops reading: after the Action object, or when the model invents an observation.
stopStrings = ["\nObservation:", "}}\n"]


def freePort() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def post(url: str, payload: dict | None = None) -> dict:
    data = None if payload is None else json.dumps(payload).encode()
    request = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=600) as response:  # noqa: S310 (local http only)
        return json.loads(response.read())


@contextmanager
def server(gguf: Path, threads: int, extra: tuple = ()):
    port = freePort()
    command = [os.environ["RASTA_LLAMA_SERVER"], "-m", str(gguf), "--host", "127.0.0.1", "--port", str(port),
               "-c", "8192", "-t", str(threads), "--parallel", "1", "--no-webui", *extra]  # fmt: skip
    process = subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    url = f"http://127.0.0.1:{port}"
    try:
        for _ in range(240):
            if process.poll() is not None:
                raise RuntimeError(f"llama-server could not load {gguf}")
            try:
                post(url + "/health")
                break
            except OSError:
                time.sleep(0.5)
        yield url
    finally:
        process.terminate()
        process.wait(timeout=30)


def chat(url: str, messages: list[dict], limit: int, **options) -> dict:
    """One greedy reply through the endpoint the dispatcher uses. Only this endpoint makes the server
    save its state after the system prompt, so other endpoints look much slower than they are."""
    payload = {"messages": messages, "temperature": 0, "seed": 0, "max_tokens": limit,
               "stop": stopStrings, "cache_prompt": True,
               "chat_template_kwargs": {"enable_thinking": False}, **options}  # fmt: skip
    return post(url + "/v1/chat/completions", payload)


def tokenIds(url: str, texts: list[str]) -> list[list[int]]:
    return [post(url + "/tokenize", {"content": text, "parse_special": True})["tokens"] for text in texts]


def checkTokens(base: Path, pruned: Path, threads: int) -> bool:
    keep = readKeep()
    cases = buildCases()
    texts = [buildSystemPrompt(project=flag) for flag in (False, True)] + [case.text for case in cases]
    names = ["oel prompt", "project prompt"] + [case.id for case in cases]
    own = textsFile.read_text(encoding="utf-8").splitlines()
    strange = ["سلام دنیا", "你好，世界", "🚚📦 naïve café", "Привет", "\t\n  x\r\n"]  # noqa: RUF001
    texts, names = texts + own + strange, names + own + strange
    with server(base, threads) as url:
        before = tokenIds(url, texts)
    with server(pruned, threads) as url:
        after = tokenIds(url, texts)
        back = [post(url + "/detokenize", {"tokens": ids})["content"] for ids in after]
    kept = set(keep)
    good = True
    for i, name in enumerate(names):
        same = [keep[token] for token in after[i]] == before[i]
        missing = sorted(set(before[i]) - kept)
        roundTrip = back[i] == texts[i]
        if name in strange:
            print(
                f"other script {name!r}: {len(before[i])} -> {len(after[i])} tokens, round trip {roundTrip}"
            )
            good &= roundTrip
        elif not same or missing or not roundTrip:
            good = False
            print(f"DIFFERENT {name}: missing old ids {missing}, round trip {roundTrip}")
    print(f"{len(cases)} cases, 2 prompts, {len(own)} own texts:", "all identical" if good else "see above")
    return good


def greedy(url: str, messages: list[dict]) -> dict:
    answer = chat(url, messages, maxTokens, logprobs=True, top_logprobs=5)
    choice, timing = answer["choices"][0], answer["timings"]
    steps = [[(top["token"], round(top["logprob"], 4)) for top in step["top_logprobs"]]
             for step in choice["logprobs"]["content"]]  # fmt: skip
    return {"text": choice["message"]["content"], "steps": steps, "tokens": timing["predicted_n"],
            "seconds": timing["predicted_ms"] / 1000}  # fmt: skip


def converse(gguf: Path, texts: list[str], threads: int) -> list[dict]:
    """Every text gets a first reply; every fourth one also gets a second turn after an observation."""
    system = {"role": "system", "content": buildSystemPrompt(project=True)}
    results = []
    with server(gguf, threads) as url:
        for i, text in enumerate(texts):
            messages = [system, {"role": "user", "content": text}]
            reply = greedy(url, messages)
            results.append({"name": text, **reply})
            if i % 4 == 0 and "Action:" in reply["text"]:
                messages += [{"role": "assistant", "content": reply["text"]},
                             {"role": "user", "content": observation}]  # fmt: skip
                results.append({"name": text + " [turn 2]", **greedy(url, messages)})
    return results


def baseReplies(base: Path, texts: list[str], threads: int, cache: Path | None) -> list[dict]:
    """The unpruned replies do not change between variants, so they can be saved once and reused."""
    key = [base.name, base.stat().st_size, buildSystemPrompt(project=True), texts, stopStrings, maxTokens]
    if cache and cache.exists():
        saved = json.loads(cache.read_text(encoding="utf-8"))
        if saved["key"] == key:
            return saved["replies"]
    replies = converse(base, texts, threads)
    if cache:
        cache.write_text(json.dumps({"key": key, "replies": replies}), encoding="utf-8")
    return replies


def decision(text: str) -> str:
    """What the dispatcher would act on: the tool call, a final answer, or neither."""
    found = text.partition("Action:")[2]
    if "{" not in found:
        return "final" if "Final:" in text else "nothing"
    found = found[found.index("{") :]
    for ending in ("", "}}", "}"):  # the server cuts the stop string "}}" off the reply
        try:
            call = json.JSONDecoder().raw_decode(found + ending)[0]
            return json.dumps([call.get("tool"), call.get("args")], sort_keys=True)
        except (json.JSONDecodeError, AttributeError):
            continue
    return "unreadable"


def reportDecisions(before: list[dict], after: list[dict]):
    """First turns only: a second turn depends on the first and may not exist for both models."""
    new = {reply["name"]: decision(reply["text"]) for reply in after}
    pairs = [(r["name"], decision(r["text"]), new[r["name"]]) for r in before if "[turn 2]" not in r["name"]]
    for name, old, now in pairs:
        if old != now:
            print(f"decision changed: {name}\n    base:   {old}\n    pruned: {now}")
    print(f"{sum(old == now for _, old, now in pairs)} of {len(pairs)} first decisions unchanged")


def checkReplies(base: Path, pruned: Path, threads: int, out: Path | None, cache: Path | None) -> bool:
    texts = [line for line in textsFile.read_text(encoding="utf-8").splitlines() if line]
    before = baseReplies(base, texts, threads, cache)
    after = converse(pruned, texts, threads)
    if out:
        out.write_text(json.dumps({"base": before, "pruned": after}, indent=1), encoding="utf-8")
    new = {reply["name"]: reply for reply in after}
    pairs = [(old, new[old["name"]]) for old in before if old["name"] in new]
    different = 0
    for old, now in pairs:
        if old["text"] != now["text"]:
            different += 1
            print(f"\nDIFFERENT {old['name']}\n  base:   {old['text']!r}\n  pruned: {now['text']!r}")
    # A smaller vocabulary spreads the softmax over fewer tokens, so compare gaps between scores.
    gaps = [abs((a[0][1] - a[1][1]) - (b[0][1] - b[1][1])) for old, now in pairs
            if old["text"] == now["text"] for a, b in zip(old["steps"], now["steps"], strict=False)
            if [x[0] for x in a[:2]] == [x[0] for x in b[:2]]]  # fmt: skip
    print(f"{len(pairs)} replies, {different} different; largest change in the top-2 gap over "
          f"{len(gaps)} steps: {max(gaps, default=0):.4f}")  # fmt: skip
    for name, runs in (("base", before), ("pruned", after)):
        print(name, f"{sum(r['tokens'] for r in runs) / sum(r['seconds'] for r in runs):.1f} tok/s decode")
    reportDecisions(before, after)
    return different == 0


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("check", choices=["tokens", "replies"])
    parser.add_argument("base", type=Path)
    parser.add_argument("pruned", type=Path)
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument("--out", type=Path, help="save all replies as JSON")
    parser.add_argument("--cache", type=Path, help="save or reuse the unpruned replies here")
    args = parser.parse_args()
    if args.check == "tokens":
        good = checkTokens(args.base, args.pruned, args.threads)
    else:
        good = checkReplies(args.base, args.pruned, args.threads, args.out, args.cache)
    raise SystemExit(0 if good else 1)


if __name__ == "__main__":
    main()
