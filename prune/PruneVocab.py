"""Cut the unused vocabulary rows (and the unused MTP block) out of a finished GGUF file.

The token table is the model's input embedding and, because the weights are tied, also its
output layer. Every row is quantised on its own, so the kept rows are copied byte for byte:
the pruned model gives exactly the same scores for the kept tokens as the original file.

    python -m prune.PruneVocab <in.gguf> <out.gguf> [--keepMtp]
"""

import argparse
from pathlib import Path

import numpy as np
from gguf import GGUFReader, GGUFValueType, GGUFWriter

from prune.KeepList import keepFile

embeddingName = "token_embd.weight"


def readKeep(path: Path = keepFile) -> list[int]:
    lines = path.read_text(encoding="utf-8").splitlines()[1:]
    return sorted(int(line.split("\t", 1)[0]) for line in lines)


def prunedFields(reader: GGUFReader, keep: list[int], dropMtp: bool) -> dict:
    """New values for the metadata that depends on token ids or on the block count."""
    arch = reader.fields["general.architecture"].contents()
    newId = {old: new for new, old in enumerate(keep)}
    tokens = reader.fields["tokenizer.ggml.tokens"].contents()
    types = reader.fields["tokenizer.ggml.token_type"].contents()
    merges = reader.fields["tokenizer.ggml.merges"].contents()
    kept = {tokens[old] for old in keep}
    changed = {
        "tokenizer.ggml.tokens": [tokens[old] for old in keep],
        "tokenizer.ggml.token_type": [types[old] for old in keep],
        "tokenizer.ggml.merges": [
            merge for merge in merges
            if merge.replace(" ", "", 1) in kept and all(part in kept for part in merge.split(" ", 1))
        ],
    }  # fmt: skip
    for name, field in reader.fields.items():
        if name.startswith("tokenizer.ggml.") and name.endswith("_token_id"):
            changed[name] = newId[field.contents()]
    if dropMtp:
        blocks = reader.fields[f"{arch}.block_count"].contents()
        extra = reader.fields[f"{arch}.nextn_predict_layers"].contents()
        recurrent = reader.fields[f"{arch}.attention.recurrent_layers"].contents()
        changed[f"{arch}.block_count"] = blocks - extra
        changed[f"{arch}.nextn_predict_layers"] = 0
        changed[f"{arch}.attention.recurrent_layers"] = recurrent[: blocks - extra]
    return changed


def prune(source: Path, target: Path, keep: list[int], dropMtp: bool = True) -> dict:
    reader = GGUFReader(source)
    arch = reader.fields["general.architecture"].contents()
    changed = prunedFields(reader, keep, dropMtp)
    trunk = changed.get(f"{arch}.block_count")
    writer = GGUFWriter(target, arch)
    for name, field in reader.fields.items():
        if name == "general.architecture" or name.startswith("GGUF."):
            continue
        kind = field.types[0]
        subKind = field.types[-1] if kind == GGUFValueType.ARRAY else None
        writer.add_key_value(name, changed.get(name, field.contents()), kind, sub_type=subKind)
    parameters = 0
    for tensor in reader.tensors:
        if trunk is not None and tensor.name.startswith(f"blk.{trunk}."):
            continue
        data = tensor.data
        if tensor.name == embeddingName:
            data = np.ascontiguousarray(data.reshape(int(tensor.shape[1]), -1)[keep])
            parameters += len(keep) * int(tensor.shape[0])
        else:
            parameters += int(tensor.n_elements)
        writer.add_tensor(tensor.name, data, raw_dtype=tensor.tensor_type)
    writer.write_header_to_file()
    writer.write_kv_data_to_file()
    writer.write_tensors_to_file()
    writer.close()
    return {"tokens": len(keep), "merges": len(changed["tokenizer.ggml.merges"]),
            "parameters": parameters, "bytes": target.stat().st_size}  # fmt: skip


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("source", type=Path)
    parser.add_argument("target", type=Path)
    parser.add_argument("--keepMtp", action="store_true", help="leave the draft (MTP) block in the file")
    args = parser.parse_args()
    if args.target.exists():
        parser.error(f"{args.target} already exists")
    print(prune(args.source, args.target, readKeep(), not args.keepMtp))


if __name__ == "__main__":
    main()
