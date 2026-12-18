import copy
import importlib.util
import json
import os
from pathlib import Path

defaultModelDir = Path(__file__).resolve().parents[1] / "models" / "Qwen3.5-2B"
modelDirEnv = "RASTA_MODEL_DIR"
threadsEnv = "RASTA_THREADS"
dtypeEnv = "RASTA_DTYPE"
requiredPackages = ("torch", "transformers")


class ModelUnavailableError(RuntimeError):
    """The local model cannot run here: missing packages or an incomplete checkpoint."""


def modelDirectory() -> Path:
    configured = os.environ.get(modelDirEnv)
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


def missingPackages() -> list[str]:
    return [name for name in requiredPackages if importlib.util.find_spec(name) is None]


def readinessProblems(source: Path | None = None) -> list[str]:
    """Explain why the local model cannot run, without importing torch or reading weights."""
    source = source if source is not None else modelDirectory()
    problems = []
    missing = missingPackages()
    if missing:
        problems.append(
            f"missing Python packages: {', '.join(missing)}. "
            "Install them with: python -m pip install -r requirements-llm.txt"
        )
    if not hasModelWeights(source):
        problems.append(
            f"no complete checkpoint in {source}. Download it with: "
            f"hf download Qwen/Qwen3.5-2B --local-dir models/Qwen3.5-2B, or set {modelDirEnv}"
        )
    return problems


def ensureReady(source: Path | None = None):
    problems = readinessProblems(source)
    if problems:
        raise ModelUnavailableError("Qwen backend unavailable: " + "; ".join(problems))


def chooseThreads() -> int:
    configured = os.environ.get(threadsEnv)
    if configured and configured.isdigit() and int(configured) > 0:
        return int(configured)
    # Matrix kernels gain little from hyperthreads; half the logical cores is a safe default.
    return max(1, (os.cpu_count() or 2) // 2)


class QwenModel:
    """Deterministic local Qwen3.5 generation with a reusable system prompt KV cache.

    torch and transformers are imported here, not at module level, so the rest of the
    project runs without them."""

    name = "qwen"

    def __init__(self, maxNewTokens: int = 160, *, source: Path | None = None, prefixCache: bool = True):
        self.source = source if source is not None else modelDirectory()
        ensureReady(self.source)

        import torch
        import transformers

        self.torch = torch
        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        if self.device == "cpu":
            torch.set_num_threads(chooseThreads())
        self.maxNewTokens = maxNewTokens
        dtype = os.environ.get(dtypeEnv) or ("float16" if self.device == "cuda" else "auto")
        if dtype != "auto":
            dtype = getattr(torch, dtype)
        self.tokenizer = transformers.AutoTokenizer.from_pretrained(self.source, local_files_only=True)
        try:
            # Qwen3.5 checkpoints are multimodal; the text tower loads through this class.
            model = transformers.AutoModelForImageTextToText.from_pretrained(
                self.source, dtype=dtype, local_files_only=True
            )
        except (ValueError, KeyError, OSError):
            model = transformers.AutoModelForCausalLM.from_pretrained(
                self.source, dtype=dtype, local_files_only=True
            )
        self.model = model.to(self.device)
        self.model.eval()
        self.usePrefixCache = prefixCache
        self.prefix = None

    def resetCache(self):
        """Drop the cached system prompt state. Call after any weight change."""
        self.prefix = None

    def formatPrompt(self, messages: list[dict]) -> str:
        return self.tokenizer.apply_chat_template(
            messages, tokenize=False, add_generation_prompt=True, enable_thinking=False
        )

    def systemPrefix(self, systemText: str):
        """Token ids and KV cache of the chat-formatted system prompt, computed once."""
        if self.prefix is not None and self.prefix[0] == systemText:
            return self.prefix[1], self.prefix[2]
        probes = [
            self.tokenizer.encode(
                self.formatPrompt(
                    [{"role": "system", "content": systemText}, {"role": "user", "content": u}]
                ),
                add_special_tokens=False,
            )
            for u in ("alpha", "omega")
        ]
        common = 0
        while common < min(map(len, probes)) and probes[0][common] == probes[1][common]:
            common += 1
        prefixIds = probes[0][: max(1, common - 2)]
        inputs = self.torch.tensor([prefixIds], device=self.device)
        with self.torch.inference_mode():
            cache = self.model(input_ids=inputs, use_cache=True).past_key_values
        self.prefix = (systemText, prefixIds, cache)
        return prefixIds, cache

    def generate(self, messages: list[dict]) -> str:
        ids = self.tokenizer.encode(self.formatPrompt(messages), add_special_tokens=False)
        options = {}
        if self.usePrefixCache and messages and messages[0]["role"] == "system":
            try:
                prefixIds, cache = self.systemPrefix(messages[0]["content"])
                if ids[: len(prefixIds)] == prefixIds and len(ids) > len(prefixIds):
                    options["past_key_values"] = copy.deepcopy(cache)
            except (RuntimeError, TypeError, ValueError, AttributeError) as error:
                print(f"Prefix cache disabled: {error}", flush=True)
                self.usePrefixCache = False
        inputs = self.torch.tensor([ids], device=self.device)
        with self.torch.inference_mode():
            try:
                tokens = self.decode(inputs, options)
            except (RuntimeError, TypeError, ValueError, IndexError) as error:
                if not options:
                    raise
                # Some cache classes (hybrid linear attention) refuse a prefilled cache in generate.
                print(f"Prefix cache disabled: {error}", flush=True)
                self.usePrefixCache = False
                tokens = self.decode(inputs, {})
        reply = self.tokenizer.decode(tokens[0, len(ids) :], skip_special_tokens=True)
        return reply.rsplit("</think>", 1)[-1].strip()

    def decode(self, inputs, options):
        return self.model.generate(
            input_ids=inputs,
            attention_mask=self.torch.ones_like(inputs),
            max_new_tokens=self.maxNewTokens,
            do_sample=False,
            pad_token_id=self.tokenizer.eos_token_id,
            stop_strings=["\nObservation:"],
            tokenizer=self.tokenizer,
            **options,
        )


if __name__ == "__main__":
    from core.Config import stampLine

    print(stampLine, flush=True)
    model = QwenModel()
    print(f"Model {model.source.name} on {model.device}")
    print(model.generate([{"role": "user", "content": "Reply with the word ready."}]))
