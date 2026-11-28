import copy
import json
import os
from pathlib import Path
from typing import Any

import torch
from transformers import AutoModelForCausalLM, AutoModelForImageTextToText, AutoTokenizer

defaultModelId = "Qwen/Qwen3.5-0.8B"
localModelDir = Path(__file__).resolve().parents[1] / "models" / "Qwen3.5-0.8B"

if not torch.cuda.is_available():
    torch.set_num_threads(min(4, os.cpu_count() or 4))


def isCompleteReply(text: str) -> bool:
    if "</think>" in text:
        text = text.split("</think>", 1)[1]
    if "Action:" in text:
        rest = text.split("Action:", 1)[1]
        brace = rest.find("{")
        if brace >= 0:
            try:
                obj, end = json.JSONDecoder().raw_decode(rest[brace:])
                return isinstance(obj, dict) and end > 0
            except json.JSONDecodeError:
                return False
    if "Final:" in text:
        after = text.split("Final:", 1)[1]
        return "\n" in after.lstrip() or len(after.strip()) >= 80
    return False


class QwenModel:
    """Local wrapper for Qwen3.5-0.8B with prefix KV caching and batched greedy decode."""

    def __init__(
        self,
        modelId: str | None = None,
        dtype: torch.dtype = torch.float32,
        maxNewTokens: int = 96,
    ):
        if modelId is None and localModelDir.exists():
            source = str(localModelDir)
        else:
            source = modelId or defaultModelId
        self.source = source
        self.maxNewTokens = maxNewTokens
        self.version = 0
        self.replyCache: dict[tuple[int, str, int], str] = {}
        self.prefixCache: tuple[int, str, tuple[int, ...], Any] | None = None
        try:
            self.tokenizer = AutoTokenizer.from_pretrained(source, local_files_only=True)
        except Exception:
            self.tokenizer = AutoTokenizer.from_pretrained(source)
        try:
            self.model = AutoModelForImageTextToText.from_pretrained(
                source, dtype=dtype, local_files_only=True
            )
        except Exception:
            try:
                self.model = AutoModelForImageTextToText.from_pretrained(source, dtype=dtype)
            except Exception:
                try:
                    self.model = AutoModelForCausalLM.from_pretrained(
                        source, dtype=dtype, local_files_only=True
                    )
                except Exception:
                    self.model = AutoModelForCausalLM.from_pretrained(source, dtype=dtype)
        self.model.eval()

    @property
    def device(self) -> torch.device:
        return next(self.model.parameters()).device

    def bumpVersion(self) -> None:
        self.version += 1
        self.replyCache.clear()
        self.prefixCache = None

    def parameterCount(self) -> int:
        return sum(p.numel() for p in self.model.parameters())

    def mlpLayers(self):
        if hasattr(self.model, "model") and hasattr(self.model.model, "language_model"):
            return self.model.model.language_model.layers
        if hasattr(self.model, "model") and hasattr(self.model.model, "layers"):
            return self.model.model.layers
        return self.model.language_model.layers

    def unembeddingMatrix(self) -> torch.Tensor:
        return self.model.get_input_embeddings().weight.detach().float()

    def finalNormWeight(self) -> torch.Tensor:
        if hasattr(self.model, "model") and hasattr(self.model.model, "language_model"):
            return self.model.model.language_model.norm.weight.detach().float()
        if hasattr(self.model, "model") and hasattr(self.model.model, "norm"):
            return self.model.model.norm.weight.detach().float()
        return self.model.language_model.norm.weight.detach().float()

    def effectiveUnembedding(self) -> torch.Tensor:
        return self.unembeddingMatrix() * self.finalNormWeight().unsqueeze(0)

    def formatPrompt(self, messages: list[dict]) -> str:
        try:
            return self.tokenizer.apply_chat_template(
                messages, tokenize=False, add_generation_prompt=True, enable_thinking=False
            )
        except TypeError:
            return self.tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)

    def cleanDecoded(self, tokenIds: list[int]) -> str:
        text = self.tokenizer.decode(tokenIds, skip_special_tokens=True)
        if "</think>" in text:
            text = text.split("</think>", 1)[1]
        return text.strip()

    def eosIds(self) -> set[int]:
        ids = {self.tokenizer.eos_token_id}
        cfgEos = getattr(self.model.generation_config, "eos_token_id", None)
        if isinstance(cfgEos, list):
            ids.update(cfgEos)
        elif cfgEos is not None:
            ids.add(cfgEos)
        ids.discard(None)
        return ids

    def systemPrefixCache(self, systemText: str):
        if (
            self.prefixCache is not None
            and self.prefixCache[0] == self.version
            and self.prefixCache[1] == systemText
        ):
            return self.prefixCache[2], self.prefixCache[3]
        probeA = self.formatPrompt(
            [{"role": "system", "content": systemText}, {"role": "user", "content": "alpha"}]
        )
        probeB = self.formatPrompt(
            [{"role": "system", "content": systemText}, {"role": "user", "content": "omega"}]
        )
        idsA = self.tokenizer.encode(probeA, add_special_tokens=False)
        idsB = self.tokenizer.encode(probeB, add_special_tokens=False)
        common = 0
        while common < min(len(idsA), len(idsB)) and idsA[common] == idsB[common]:
            common += 1
        prefixIds = tuple(idsA[: max(1, common - 2)])
        inp = torch.tensor([prefixIds], dtype=torch.long, device=self.device)
        with torch.no_grad():
            out = self.model(input_ids=inp, use_cache=True, logits_to_keep=1)
        self.prefixCache = (self.version, systemText, prefixIds, out.past_key_values)
        return prefixIds, out.past_key_values

    def decodeStaggered(self, suffixes: list[list[int]], baseCache, limit: int) -> list[str]:
        count = len(suffixes)
        cache = copy.deepcopy(baseCache)
        if count > 1:
            cache.reorder_cache(torch.zeros(count, dtype=torch.long, device=self.device))
        shared = min(len(s) for s in suffixes)
        chunk = torch.tensor([s[:shared] for s in suffixes], dtype=torch.long, device=self.device)
        with torch.no_grad():
            out = self.model(input_ids=chunk, cache=cache, use_cache=True, logits_to_keep=1)
        cache = out.past_key_values
        lastLogits = out.logits[:, -1, :]
        active = list(range(count))
        generated: list[list[int]] = [[] for _ in range(count)]
        eos = self.eosIds()
        pos = shared
        while active:
            keepSlots, stepTokens, nextActive = [], [], []
            for slot, idx in enumerate(active):
                if pos < len(suffixes[idx]):
                    tok = suffixes[idx][pos]
                else:
                    tok = int(lastLogits[slot].argmax())
                    if tok in eos:
                        continue
                    generated[idx].append(tok)
                    txt = self.cleanDecoded(generated[idx])
                    if len(generated[idx]) >= limit or isCompleteReply(txt):
                        continue
                keepSlots.append(slot)
                stepTokens.append(tok)
                nextActive.append(idx)
            if not nextActive:
                break
            if len(keepSlots) < len(active):
                cache.reorder_cache(torch.tensor(keepSlots, dtype=torch.long, device=self.device))
            active = nextActive
            stepInput = torch.tensor(stepTokens, dtype=torch.long, device=self.device).unsqueeze(1)
            with torch.no_grad():
                out = self.model(input_ids=stepInput, cache=cache, use_cache=True, logits_to_keep=1)
            cache = out.past_key_values
            lastLogits = out.logits[:, -1, :]
            pos += 1
        return [self.cleanDecoded(g) for g in generated]

    def generateBatch(self, batchMessages: list[list[dict]], maxNewTokens: int | None = None) -> list[str]:
        limit = maxNewTokens or self.maxNewTokens
        prompts = [self.formatPrompt(msgs) for msgs in batchMessages]
        results: list[str | None] = [self.replyCache.get((self.version, p, limit)) for p in prompts]
        pending = [i for i, r in enumerate(results) if r is None]
        if not pending:
            return [r or "" for r in results]
        firstMsgs = batchMessages[pending[0]]
        sysText = firstMsgs[0]["content"] if firstMsgs and firstMsgs[0]["role"] == "system" else None
        sameSys = sysText is not None and all(
            batchMessages[i] and batchMessages[i][0] == {"role": "system", "content": sysText}
            for i in pending
        )
        fullIds = [self.tokenizer.encode(prompts[i], add_special_tokens=False) for i in pending]
        if sameSys:
            prefixIds, baseCache = self.systemPrefixCache(sysText)
            if all(
                tuple(ids[: len(prefixIds)]) == prefixIds and len(ids) > len(prefixIds) for ids in fullIds
            ):
                idMap = dict(zip(pending, fullIds, strict=True))
                order = sorted(pending, key=lambda idx: len(idMap[idx]))
                buckets: list[list[int]] = []
                for idx in order:
                    if not buckets or len(idMap[idx]) - len(idMap[buckets[-1][0]]) > 20:
                        buckets.append([idx])
                    else:
                        buckets[-1].append(idx)
                for bucket in buckets:
                    suffixes = [idMap[idx][len(prefixIds) :] for idx in bucket]
                    decoded = self.decodeStaggered(suffixes, baseCache, limit)
                    for idx, reply in zip(bucket, decoded, strict=True):
                        self.replyCache[(self.version, prompts[idx], limit)] = reply
                        results[idx] = reply
                return [r or "" for r in results]
        for idx, ids in zip(pending, fullIds, strict=True):
            inp = torch.tensor([ids], dtype=torch.long, device=self.device)
            with torch.no_grad():
                out = self.model.generate(
                    input_ids=inp,
                    max_new_tokens=limit,
                    do_sample=False,
                    pad_token_id=self.tokenizer.eos_token_id,
                )
            reply = self.cleanDecoded(out[0, inp.shape[1] :].tolist())
            self.replyCache[(self.version, prompts[idx], limit)] = reply
            results[idx] = reply
        return [r or "" for r in results]

    def generate(self, messages: list[dict], maxNewTokens: int | None = None) -> str:
        return self.generateBatch([messages], maxNewTokens)[0]

    def __call__(self, messages: list[dict]) -> str:
        return self.generate(messages)
