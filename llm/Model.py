import json
import os
from pathlib import Path

defaultModelDir = Path(__file__).resolve().parents[1] / "models" / "Qwen3.5-2B"


def modelDirectory() -> Path:
    configured = os.environ.get("RASTA_MODEL_DIR")
    return Path(configured).expanduser().resolve() if configured else defaultModelDir


def hasModelWeights(directory: Path) -> bool:
    """Check locally for a complete single-file or indexed checkpoint."""
    if not (directory / "config.json").is_file():
        return False
    for filename in ("model.safetensors", "pytorch_model.bin"):
        direct = directory / filename
        if direct.is_file() and direct.stat().st_size > 0:
            return True
        index = directory / f"{filename}.index.json"
        if not index.is_file():
            continue
        try:
            weightMap = json.loads(index.read_text(encoding="utf-8"))["weight_map"]
        except (OSError, ValueError, KeyError, TypeError):
            continue
        if (
            isinstance(weightMap, dict)
            and weightMap
            and all(
                isinstance(name, str)
                and bool(name)
                and (directory / name).resolve().is_relative_to(directory.resolve())
                and (directory / name).is_file()
                and (directory / name).stat().st_size > 0
                for name in weightMap.values()
            )
        ):
            return True
    return False


class QwenModel:
    """Run deterministic text generation using local Qwen3.5 model files."""

    def __init__(self, maxNewTokens: int = 128, *, source: Path | None = None):
        self.source = source if source is not None else modelDirectory()
        if not hasModelWeights(self.source):
            raise FileNotFoundError(f"Qwen checkpoint is incomplete in {self.source}")

        import torch
        from transformers import AutoModelForImageTextToText, AutoTokenizer

        self.torch = torch
        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        self.maxNewTokens = maxNewTokens
        dtype = torch.float16 if self.device == "cuda" else "auto"
        self.tokenizer = AutoTokenizer.from_pretrained(self.source, local_files_only=True)
        self.model = AutoModelForImageTextToText.from_pretrained(
            self.source, dtype=dtype, local_files_only=True
        ).to(self.device)
        self.model.eval()

    def generate(self, messages: list[dict]) -> str:
        prompt = self.tokenizer.apply_chat_template(
            messages, tokenize=False, add_generation_prompt=True, enable_thinking=False
        )
        inputs = self.tokenizer(prompt, return_tensors="pt", add_special_tokens=False).to(self.device)
        with self.torch.inference_mode():
            tokens = self.model.generate(
                **inputs,
                max_new_tokens=self.maxNewTokens,
                do_sample=False,
                pad_token_id=self.tokenizer.eos_token_id,
            )
        reply = self.tokenizer.decode(tokens[0, inputs["input_ids"].shape[1] :], skip_special_tokens=True)
        return reply.rsplit("</think>", 1)[-1].strip()


if __name__ == "__main__":
    from core.Config import stampLine

    print(stampLine, flush=True)
    model = QwenModel()
    print(f"Model {model.source.name} on {model.device}")
    print(model.generate([{"role": "user", "content": "Reply with the word ready."}]))
