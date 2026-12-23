# Making Qwen3.5-2B faster for the dispatcher

On this laptop (i5-10400H) every generated token reads all the weights from memory, so speed is set by
file size: about 24 GB/s divided by the bytes read per token. The word table (248,070 tokens) is read in
full for every token and was about a third of the Q4_K_M file. We only use English, JSON and some Roman
Urdu, so we removed the words we never need.

## Steps

1. `KeepList.py` writes `KeepList.tsv` (80,618 tokens, each with the reason it is kept): everything in the
   project's docs and code, an English dictionary in several forms, casual spellings, Roman Urdu, all
   punctuation, digits and spaces, every single byte (so any text can still be typed), and all special tokens.
   The evaluation cases are never used to choose words.
2. `PruneVocab.py` copies the kept rows byte for byte and drops the unused MTP block. The 24 layers are
   unchanged, so scores for kept words are the same as before.
3. `Compare.py` checks that claim: token ids for all 73 cases, and greedy replies on `Texts.txt`.
4. `Speed.py` times dispatcher calls and records load and temperature.
5. `Calibration.py` and `PruneFfn.py` make the feed-forward layers narrower. This changes the model.

## Commands

`tools` is the folder with llama.cpp and the GGUF files. Needs gguf, numpy and tokenizers, plus
`llama-server`, `llama-quantize` and `llama-imatrix` from llama.cpp (commit 4ad6576).

```bash
python -m prune.KeepList --model models/Qwen3.5-2B --project .
python -m prune.PruneVocab $tools/gguf/qwen3.5-2b-Q4_K_M.gguf $tools/gguf/qwen3.5-2b-vocab-Q4_K_M.gguf
export RASTA_LLAMA_SERVER=$tools/llama.cpp/build/bin/llama-server
python -m prune.Compare tokens $tools/gguf/qwen3.5-2b-Q4_K_M.gguf $tools/gguf/qwen3.5-2b-vocab-Q4_K_M.gguf --threads 6
python -m prune.Compare replies $tools/gguf/qwen3.5-2b-Q4_K_M.gguf $tools/gguf/qwen3.5-2b-vocab-Q4_K_M.gguf --threads 6 --cache outputs/base_replies_t6.json
python -m prune.Speed $tools/gguf/qwen3.5-2b-vocab-Q4_K_M.gguf --threads 6
```

The committed `KeepList.tsv` is the one that was used; skip the first command to rebuild the same file.
The narrower model starts from the unquantised file:

```bash
python -m prune.PruneVocab $tools/gguf/qwen3.5-2b-bf16.gguf $tools/gguf/qwen3.5-2b-vocab-bf16.gguf
python -m prune.Calibration outputs/base_replies_t6.json outputs/calibration.txt
$tools/llama.cpp/build/bin/llama-imatrix -m $tools/gguf/qwen3.5-2b-vocab-Q4_K_M.gguf -f outputs/calibration.txt -o outputs/calibration.imatrix.gguf --parse-special --no-ppl -c 1024 -b 1024 -t 6
python -m prune.PruneFfn $tools/gguf/qwen3.5-2b-vocab-bf16.gguf outputs/calibration.imatrix.gguf $tools/gguf/qwen3.5-2b-vocab-ffn5632-bf16.gguf --width 5632
$tools/llama.cpp/build/bin/llama-quantize $tools/gguf/qwen3.5-2b-vocab-ffn5632-bf16.gguf $tools/gguf/qwen3.5-2b-vocab-ffn5632-Q4_K_M.gguf Q4_K_M 6
```

## Speed and agreement with the unpruned model

Quiet machine, 6 threads, 5 requests, system prompt cached. "Decisions" counts first replies on our own
40 requests (`Texts.txt`) that lead to the same tool call or refusal as the unpruned model.

| Variant | Parameters | File | Prefill tok/s | Decode tok/s | s per reply | Same decisions |
|---|---|---|---|---|---|---|
| Unpruned Q4_K_M | 1.94B | 1,323 MB | 63.8 | 19.4 | 3.2 | 40/40 |
| Vocabulary cut, Q4_K_M | 1.54B | 995 MB | 69.5 | 23.9 | 2.7 | 40/40 |
| Vocabulary + 8% narrower FFN, Q4_K_M | 1.46B | 950 MB | 72.1 | 25.4 | 2.2 | 23/40 |
| Vocabulary cut, Q4_0 | 1.54B | 913 MB | 63.1 | 26.6 | 3.1 | 17/40 |

Accuracy on the 73 cases: pending the final prompt.

The target is 20 to 30 tok/s and 10 to 20 s for a whole prompt, without model loading. The vocabulary cut
meets the first, so the lossy variants are kept only as comparison points. Whole prompts are slowed mainly
by the route tool's `path` list, up to 1,661 of the 1,793 tokens the model reads back. Leaving it out of the
observation is estimated (not yet measured) to bring the median from about 18 s to 7 s on the v2 prompt.

## Good to know

- Replies change slightly between 3, 4 and 6 threads on the same file (rounding). Compare models only at
  the same thread count.
- Tried without gain: huge pages, CPU pinning, n-gram drafting (slower). Drafting with the MTP block gave
  about 6% but changed a reply, so the block was dropped.
- Other scripts (Urdu, Chinese, emoji) still work but are spelled out byte by byte, which is slower and
  which the model understands less well.
