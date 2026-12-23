"""Write the calibration text for FFN pruning: our own requests, never the evaluation cases.

    python -m prune.Calibration <base_replies.json> <out.txt>

Each document holds one system prompt and a few exchanges in the chat format. The replies are the
unpruned model's own (saved by prune.Compare --cache); some plain project English is added.
"""

import argparse
import json
from pathlib import Path

from llm.Prompt import buildSystemPrompt
from prune.Compare import textsFile

exchanges = 4


def turn(role: str, text: str) -> str:
    return f"<|im_start|>{role}\n{text}<|im_end|>\n"


def buildText(replies: dict[str, str], readme: str) -> str:
    texts = [line for line in textsFile.read_text(encoding="utf-8").splitlines() if line]
    documents = []
    for start in range(0, len(texts), exchanges):
        project = (start // exchanges) % 3 != 2  # every third document uses the OEL prompt
        parts = [turn("system", buildSystemPrompt(project=project))]
        for text in texts[start : start + exchanges]:
            parts += [turn("user", text), turn("assistant", "<think>\n\n</think>\n\n" + replies[text])]
        documents.append("".join(parts))
    return "\n".join([*documents, readme])


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("replies", type=Path)
    parser.add_argument("target", type=Path)
    args = parser.parse_args()
    saved = json.loads(args.replies.read_text(encoding="utf-8"))["replies"]
    readme = (Path(__file__).parents[1] / "README.md").read_text(encoding="utf-8")[:6000]
    args.target.write_text(buildText({r["name"]: r["text"] for r in saved}, readme), encoding="utf-8")


if __name__ == "__main__":
    main()
