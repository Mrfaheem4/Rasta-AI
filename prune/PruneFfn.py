"""Make every feed-forward layer narrower by dropping its least used hidden units.

A hidden unit j adds activation_j * down[:, j] to the layer output, so its importance is
mean(activation_j^2) * |down[:, j]|^2. llama-imatrix measures the first factor on calibration text.
All layers get the same new width, because llama.cpp reads a single width for this model.
Works on the unquantised (bf16) file; quantise the result with llama-quantize afterwards.

    python -m prune.PruneFfn <in-bf16.gguf> <imatrix.gguf> <out-bf16.gguf> --width 5632

Given an .npz from WeightProgram.py instead of an imatrix, it uses the units and the rewritten output
weights stored there.
"""

import argparse
from pathlib import Path

import numpy as np
from gguf import GGUFReader, GGUFValueType, GGUFWriter


def asFloat(tensor) -> np.ndarray:
    """bf16 is the upper half of a float32."""
    raw = np.ascontiguousarray(tensor.data).view(np.uint16).astype(np.uint32) << 16
    return raw.view(np.float32).reshape(int(tensor.shape[1]), int(tensor.shape[0]))


def chooseUnits(down: np.ndarray, squares: np.ndarray, width: int) -> tuple[np.ndarray, float]:
    """down has one column per hidden unit. Returns the kept units and the share of importance lost."""
    importance = squares * (down.astype(np.float64) ** 2).sum(axis=0)
    keep = np.sort(np.argsort(-importance, kind="stable")[:width])
    return keep, 1 - importance[keep].sum() / importance.sum()


def pruneFfn(source: Path, guide: Path, target: Path, width: int) -> list[float]:
    reader = GGUFReader(source)
    edit = np.load(guide) if guide.suffix == ".npz" else None
    measured = {} if edit else {tensor.name: tensor.data for tensor in GGUFReader(guide).tensors}
    arch = reader.fields["general.architecture"].contents()
    tensors = {tensor.name: tensor for tensor in reader.tensors}
    kept, lost = {}, []
    for name, tensor in tensors.items():
        if name.endswith(".ffn_down.weight") and edit:
            kept[name.split(".")[1]] = edit[f"keep{name.split('.')[1]}"]
        elif name.endswith(".ffn_down.weight"):
            squares = measured[name + ".in_sum2"].reshape(-1).astype(np.float64)
            kept[name.split(".")[1]], share = chooseUnits(asFloat(tensor), squares, width)
            lost.append(float(share))
    writer = GGUFWriter(target, arch)
    for name, field in reader.fields.items():
        if name == "general.architecture" or name.startswith("GGUF."):
            continue
        kind = field.types[0]
        subKind = field.types[-1] if kind == GGUFValueType.ARRAY else None
        value = width if name == f"{arch}.feed_forward_length" else field.contents()
        writer.add_key_value(name, value, kind, sub_type=subKind)
    for name, tensor in tensors.items():
        data = tensor.data
        if ".ffn_" in name:
            units = kept[name.split(".")[1]]
            rows = data.view(np.uint16).reshape(int(tensor.shape[1]), int(tensor.shape[0]))
            if ".ffn_down." in name:
                rows = edit[f"down{name.split('.')[1]}"] if edit else rows[:, units]
            else:
                rows = rows[units]
            data = np.ascontiguousarray(rows).view(np.uint8)
        writer.add_tensor(name, data, raw_dtype=tensor.tensor_type)
    writer.write_header_to_file()
    writer.write_kv_data_to_file()
    writer.write_tensors_to_file()
    writer.close()
    return lost


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("source", type=Path)
    parser.add_argument("guide", type=Path, help="imatrix.gguf or WeightProgram .npz")
    parser.add_argument("target", type=Path)
    parser.add_argument("--width", type=int, required=True)
    args = parser.parse_args()
    if args.width % 256:
        parser.error("the width must be a multiple of 256, the block size of the quantised formats")
    if args.target.exists():
        parser.error(f"{args.target} already exists")
    lost = pruneFfn(args.source, args.guide, args.target, args.width)
    if lost:
        print("importance lost per layer (%):", " ".join(f"{100 * share:.2f}" for share in lost))


if __name__ == "__main__":
    main()
