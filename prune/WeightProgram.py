"""Weight-space edit that removes feed-forward units and rewrites the weights that remain.

Plain pruning (PruneFfn.py) deletes units and loses what they did. Here the output matrix of each
layer is rewritten so the kept units also do the work of the removed ones. Forward passes only: no
gradients and no training. Layers are done in order, one in memory at a time, and each layer sees the
output of the already edited layers, so later edits also absorb earlier errors.

With A the hidden activations and C = mean(A^T A), the best new output matrix for the kept units K is
    down_K + down_R C_RK C_KK^-1
and the cost of removing unit j is |down_j|^2 / (C^-1)_jj: small if the others can stand in for it.

    python -m prune.WeightProgram <hf dir> <calibration.txt> <edit.npz> --width 5632
"""

import argparse
import json
from pathlib import Path

import numpy as np
import torch
from safetensors import safe_open
from tokenizers import Tokenizer
from transformers.models.qwen3_5.configuration_qwen3_5 import Qwen3_5TextConfig
from transformers.models.qwen3_5.modeling_qwen3_5 import Qwen3_5DecoderLayer, Qwen3_5TextRotaryEmbedding

sequenceLength = 768
heldOutEvery = 6  # every sixth sequence is only used to measure the error
rounds = 8
prefix = "model.language_model."


def removeUnits(down: torch.Tensor, moment: torch.Tensor, width: int, ridge: float = 0.01):
    """down: outputs x units. moment: C. Returns kept unit indices and their rewritten columns."""
    units = down.shape[1]
    damping = ridge * moment.diagonal().mean()
    inverse = torch.linalg.inv(moment.double() + damping * torch.eye(units, dtype=torch.float64))
    keep, weights = torch.arange(units), down.double()
    for step in range(rounds):
        count = (units - width) * (step + 1) // rounds - (units - width) * step // rounds
        if count == 0:
            continue
        cost = (weights**2).sum(0) / inverse.diagonal()
        order = cost.argsort()
        gone, stay = order[:count], order[count:].sort().values
        # inverse[gone, gone]^-1 @ inverse[gone, stay] is minus the best stand-in for the removed units
        solved = torch.linalg.solve(inverse[gone][:, gone], inverse[gone][:, stay])
        weights = weights[:, stay] - weights[:, gone] @ solved
        inverse = inverse[stay][:, stay] - inverse[stay][:, gone] @ solved
        keep = keep[stay]
    return keep, weights.float()


def plainUnits(down: torch.Tensor, moment: torch.Tensor, width: int) -> torch.Tensor:
    return (moment.diagonal() * (down**2).sum(0)).argsort(descending=True)[:width].sort().values


def relativeError(target: torch.Tensor, output: torch.Tensor) -> float:
    return float(((target - output) ** 2).sum() / (target**2).sum())


def toBfloat16(values: torch.Tensor) -> np.ndarray:
    return values.to(torch.bfloat16).contiguous().view(torch.uint16).numpy()


@torch.inference_mode()
def program(model: Path, text: str, width: int) -> dict[str, np.ndarray]:
    config = Qwen3_5TextConfig(**json.loads((model / "config.json").read_text())["text_config"])
    config._attn_implementation = "sdpa"
    ids = Tokenizer.from_file(str(model / "tokenizer.json")).encode(text).ids
    count = len(ids) // sequenceLength
    tokens = torch.tensor(ids[: count * sequenceLength]).view(count, sequenceLength)
    held = torch.arange(count) % heldOutEvery == heldOutEvery - 1
    print(f"{count} sequences of {sequenceLength} tokens, {int(held.sum())} held out", flush=True)
    edit = {}
    with safe_open(next(model.glob("*.safetensors")), "pt") as file:
        names = list(file.keys())
        state = file.get_tensor(prefix + "embed_tokens.weight")[tokens].float()
        positions = torch.arange(sequenceLength).view(1, 1, -1).expand(3, count, -1)
        rotary = Qwen3_5TextRotaryEmbedding(config=config)(state, positions)
        for index in range(config.num_hidden_layers):
            start = f"{prefix}layers.{index}."
            layer = Qwen3_5DecoderLayer(config, index).float().eval()
            layer.load_state_dict({n[len(start) :]: file.get_tensor(n) for n in names if n.startswith(start)})
            normed = layer.input_layernorm(state)
            if layer.block_type == "linear_attention":
                state = state + layer.linear_attn(hidden_states=normed)
            else:  # without a mask, sdpa applies the causal mask itself
                state = state + layer.self_attn(normed, position_embeddings=rotary, attention_mask=None)[0]
            normed = layer.post_attention_layernorm(state)
            hidden = layer.mlp.act_fn(layer.mlp.gate_proj(normed)) * layer.mlp.up_proj(normed)
            down = layer.mlp.down_proj.weight
            seen = hidden[~held].flatten(0, 1)
            moment = seen.T @ seen / len(seen)
            keep, rewritten = removeUnits(down, moment, width)
            plain = plainUnits(down, moment, width)
            test = hidden[held].flatten(0, 1)
            target = test @ down.T
            before = relativeError(target, test[:, plain] @ down[:, plain].T)
            after = relativeError(target, test[:, keep] @ rewritten.T)
            print(f"layer {index}: held-out error {before:.4f} plain, {after:.4f} rewritten", flush=True)
            state = state + hidden[..., keep] @ rewritten.T
            edit[f"keep{index}"], edit[f"down{index}"] = keep.numpy(), toBfloat16(rewritten)
    return edit


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("model", type=Path)
    parser.add_argument("text", type=Path, nargs="+")
    parser.add_argument("target", type=Path)
    parser.add_argument("--width", type=int, required=True)
    parser.add_argument("--threads", type=int, default=4)
    args = parser.parse_args()
    torch.set_num_threads(args.threads)
    text = "\n".join(path.read_text(encoding="utf-8") for path in args.text)
    np.savez(args.target, **program(args.model, text, args.width))


if __name__ == "__main__":
    main()
