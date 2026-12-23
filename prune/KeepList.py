"""Choose which Qwen3.5-2B tokens the dispatcher keeps, and write them down for review.

A token is kept if any source below produces it. The 73 evaluation cases are never a source:
their files are skipped here and only checked afterwards (yes or no) by CheckCases.py.

    python -m prune.KeepList --model <hf dir> --project <repo> [--project <repo> ...]
"""

import argparse
import json
import re
import string
import subprocess
from pathlib import Path

from tokenizers import Tokenizer

here = Path(__file__).parent
keepFile = here / "KeepList.tsv"
summaryFile = here / "KeepSummary.json"
# These hold the evaluated requests (or quote them), so they must not influence the choice.
evaluationFiles = {"prompts.md", "llm/Cases.py", "llm/Requests.py"}
textSuffixes = {".py", ".md", ".txt", ".ts", ".tsx", ".js", ".jsx", ".css", ".html", ".json", ".toml"}
dictionaries = ["/usr/share/dict/american-english", "/usr/share/dict/british-english"]
symbols = "–—‘’“”…•·°×÷±≤≥≠≈→←↑↓✓✔✗✘€£¥₨₹§©®™½¼¾²³µπ"  # noqa: RUF001
wordPattern = re.compile(r"[^\W\d_]+")
camelPattern = re.compile(r"[A-Z]?[a-z]+|[A-Z]+(?![a-z])")


def byteDecoder() -> dict[str, int]:
    """GPT-2 BPE writes each raw byte as one printable character; this is the way back."""
    printable = [*range(33, 127), *range(161, 173), *range(174, 256)]
    table = {chr(byte): byte for byte in printable}
    extra = 0
    for byte in range(256):
        if byte not in printable:
            table[chr(256 + extra)] = byte
            extra += 1
    return table


def wordForms(words) -> set[str]:
    """Each word plain, capitalised and in capitals, with and without a leading space."""
    forms = set()
    for word in words:
        for form in {word, word.lower(), word.capitalize(), word.upper()}:
            forms |= {form, " " + form}
    return forms


def projectTexts(root: Path) -> list[str]:
    command = ["git", "-C", str(root), "ls-files", "--cached", "--others", "--exclude-standard"]
    names = subprocess.run(command, capture_output=True, text=True, check=True).stdout.splitlines()
    texts = []
    for name in sorted(set(names)):
        path = root / name
        skipped = name in evaluationFiles or name.startswith(("prune/", "tests/")) or "lock" in path.name
        if skipped or path.suffix not in textSuffixes or not path.is_file():
            continue
        texts.append(path.read_text(encoding="utf-8", errors="ignore"))
    return texts


def readWords(path) -> list[str]:
    lines = Path(path).read_text(encoding="utf-8").splitlines()
    return [word for line in lines if not line.startswith("#") for word in line.split()]


def chatExtras(model: Path) -> list[str]:
    """The chat template and JSON shapes in the spacings a model tends to write."""
    sample = {"tool": "x", "args": {"a": [1, 2, {"b": None, "c": True, "d": False}], "e": -1.5, "f": "g"}}
    shapes = [json.dumps(sample, indent=indent, separators=pair)
              for indent in (None, 1, 2, 4) for pair in ((",", ":"), (", ", ": "))]  # fmt: skip
    return [(model / "chat_template.jinja").read_text(encoding="utf-8"), *shapes]


def buildKeep(model: Path, projects: list[Path]) -> tuple[dict[int, str], dict[str, int]]:
    tokenizer = Tokenizer.from_file(str(model / "tokenizer.json"))
    raw = json.loads((model / "tokenizer.json").read_text(encoding="utf-8"))
    vocab = raw["model"]["vocab"]
    decoder = byteDecoder()
    keep: dict[int, str] = {}

    def add(ids, reason: str):
        for tokenId in ids:
            keep.setdefault(tokenId, reason)

    def addTexts(texts, reason: str):
        for encoding in tokenizer.encode_batch(list(texts), add_special_tokens=False):
            add(encoding.ids, reason)

    add((token["id"] for token in raw["added_tokens"]), "special")
    add((vocab[char] for char in decoder), "byte")
    plain = set((string.digits + string.punctuation + string.whitespace).encode())
    add((i for token, i in vocab.items() if all(decoder[c] in plain for c in token)), "symbol")

    texts = [text for root in projects for text in projectTexts(root)] + chatExtras(model)
    addTexts(texts, "project")
    words = {word for text in texts for word in wordPattern.findall(text)}
    words |= {part for word in words for part in camelPattern.findall(word)}
    addTexts(wordForms(words), "project")
    addTexts(wordForms(readWords(here / "RomanUrdu.txt")), "roman-urdu")
    addTexts(wordForms(readWords(here / "CasualEnglish.txt")), "casual")
    addTexts([form for symbol in symbols for form in (symbol, " " + symbol)], "symbol")
    addTexts(wordForms(word for path in dictionaries for word in readWords(path)), "english")

    # The tokenizer glues one punctuation mark to the word after it ("-existent", "(road", "_route").
    marks = {char for char, byte in decoder.items() if chr(byte) in string.punctuation}
    space = next(char for char, byte in decoder.items() if byte == ord(" "))
    for token, tokenId in vocab.items():
        if token[0] in marks and (vocab.get(token[1:]) in keep or vocab.get(space + token[1:]) in keep):
            keep.setdefault(tokenId, "punctuation+word")

    # A kept token is only reachable if the pieces it is merged from are kept as well.
    parents = {}
    for merge in raw["model"]["merges"]:
        left, right = merge.split(" ") if isinstance(merge, str) else merge
        parents.setdefault(vocab[left + right], (vocab[left], vocab[right]))
    pending = list(keep)
    while pending:
        for part in parents.get(pending.pop(), ()):
            if part not in keep:
                keep[part] = "merge-part"
                pending.append(part)
    total = len(vocab) + len(raw["added_tokens"])
    counts = {reason: list(keep.values()).count(reason) for reason in sorted(set(keep.values()))}
    return keep, {"originalTokens": total, "keptTokens": len(keep), **counts}


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--project", type=Path, action="append", required=True)
    args = parser.parse_args()
    keep, summary = buildKeep(args.model, args.project)
    tokenizer = Tokenizer.from_file(str(args.model / "tokenizer.json"))
    with keepFile.open("w", encoding="utf-8") as file:
        file.write("oldId\treason\ttoken\n")
        for tokenId in sorted(keep):
            file.write(f"{tokenId}\t{keep[tokenId]}\t{json.dumps(tokenizer.id_to_token(tokenId))}\n")
    summaryFile.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
