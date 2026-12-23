# Making Qwen3.5-2B faster for the dispatcher

On this laptop (i5-10400H) every generated token reads all the weights from memory, so speed is set by
file size: about 24 GB/s divided by the bytes read per token. The word table (248,070 tokens) is read in
full for every token and was about a third of the Q4_K_M file. We only use English, JSON and some Roman
Urdu, so we removed the words we never need.

## Steps

1. `KeepList.py` writes `KeepList.tsv` (80,618 tokens, each with the reason it is kept): everything in the
   project's docs and code, an English dictionary in several forms, casual spellings, Roman Urdu, all
   punctuation, digits and spaces, every single byte (so any text can still be typed), and all special tokens.
   The evaluation cases are not a source. The project docs quote two of them (project-08 and project-11), so
   the words of those two were seen.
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

## Accuracy on the 73 cases

Prompt v5, 6 threads, 12 s time check, quiet machine. Half of the cases (37) were used to tune the prompt.

| | Unpruned | Vocabulary cut |
|---|---|---|
| Passed | 53 (73%) | 53 (73%) |
| planRoute / plan_route | 25 of 31 / 1 of 5 | 25 of 31 / 1 of 5 |
| simulate / reschedule | 6 of 8 / 4 of 9 | 6 of 8 / 4 of 9 |
| query_risk / tunnelShortcut | 6 of 7 / 4 of 4 | 6 of 7 / 4 of 4 |
| Refusal or question | 7 of 9 | 7 of 9 |
| Unsafe calls | teacher-T06, teacher-T08 | the same two |
| Seconds per prompt, median / slowest | 9.3 / 29.2 | 9.9 / 26.9 |
| Within 20 s | 69 of 73 | 71 of 73 |

No case was gained or lost, and 70 of 73 runs are word for word the same. **The vocabulary cut is accepted.**
The narrower model and Q4_0 were not scored on the cases: they changed too many of our own 40 decisions.

The target is 20 to 30 tok/s and at most 20 s for a whole prompt, without model loading. The vocabulary cut
meets the first. Two prompts still go over 20 s. The two unsafe calls also happen without pruning, so
they need a check in the dispatcher.

`python -m prune.Flips <unpruned results> <pruned results>` prints this comparison.

## Weight-space edit (not finished)

`WeightProgram.py` removes 512 of 6,144 hidden units per layer and rewrites the output weights of the rest to
make up for them, using forward passes only. On held-out text it cut the error of the layers we measured by
about 30 to 60% compared with plain removal. We stopped it before a full model was built, so its accuracy is
unknown. The idea of editing weights directly is from Takehi, Teoh, Zhang and Khattab, "Sparks of Weight-Space
Programming" (2026), which does not cover pruning. The rewrite is close to known retraining-free pruning such
as Olica (ICML 2025, arXiv 2506.08436).

## Good to know

- Replies change slightly between 3, 4 and 6 threads on the same file (rounding). Compare models only at
  the same thread count.
- Tried without gain: huge pages, CPU pinning, n-gram drafting (slower). Drafting with the MTP block gave
  about 6% but changed a reply, so the block was dropped.
- Other scripts (Urdu, Chinese, emoji) still work but are spelled out byte by byte, which is slower and
  which the model understands less well.
