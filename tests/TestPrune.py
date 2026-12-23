"""The keep-list and the GGUF cutter, checked without the model or its weights."""

import numpy as np
import pytest

gguf = pytest.importorskip("gguf")
pytest.importorskip("tokenizers")

from prune.KeepList import byteDecoder, evaluationFiles, keepFile, wordForms  # noqa: E402
from prune.PruneFfn import chooseUnits  # noqa: E402
from prune.PruneVocab import prune, readKeep  # noqa: E402


def writeTiny(path):
    """Six tokens (two letters, their merge, a second merge, an unused one, a special) and an MTP block."""
    writer = gguf.GGUFWriter(path, "qwen35")
    writer.add_block_count(2)
    writer.add_uint32("qwen35.nextn_predict_layers", 1)
    writer.add_array("qwen35.attention.recurrent_layers", [True, False])
    writer.add_token_list(["a", "b", "ab", "abb", "z", "<|end|>"])
    writer.add_token_types([1, 1, 1, 1, 1, 3])
    writer.add_token_merges(["a b", "ab b"])
    writer.add_eos_token_id(5)
    rows = np.arange(6 * 4, dtype=np.float32).reshape(6, 4)
    writer.add_tensor("token_embd.weight", rows)
    writer.add_tensor("blk.0.ffn_up.weight", np.ones((2, 4), dtype=np.float32))
    writer.add_tensor("blk.1.ffn_up.weight", np.ones((2, 4), dtype=np.float32))
    writer.write_header_to_file()
    writer.write_kv_data_to_file()
    writer.write_tensors_to_file()
    writer.close()
    return rows


def testPruneKeepsRowsMergesAndSpecialIds(tmp_path):
    rows = writeTiny(tmp_path / "in.gguf")
    keep = [0, 1, 2, 5]
    prune(tmp_path / "in.gguf", tmp_path / "out.gguf", keep)
    reader = gguf.GGUFReader(tmp_path / "out.gguf")
    tensors = {tensor.name: tensor.data for tensor in reader.tensors}
    assert np.array_equal(tensors["token_embd.weight"], rows[keep])
    assert "blk.1.ffn_up.weight" not in tensors
    assert reader.fields["tokenizer.ggml.tokens"].contents() == ["a", "b", "ab", "<|end|>"]
    assert reader.fields["tokenizer.ggml.merges"].contents() == ["a b"]
    assert reader.fields["tokenizer.ggml.eos_token_id"].contents() == 3
    assert reader.fields["qwen35.block_count"].contents() == 1


def testKeepListHasEveryByteAndSpecialToken():
    lines = keepFile.read_text(encoding="utf-8").splitlines()[1:]
    reasons = [line.split("\t")[1] for line in lines]
    assert reasons.count("byte") == len(byteDecoder()) == 256
    assert reasons.count("special") == 26
    keep = readKeep()
    assert keep == sorted(set(keep))


def testEvaluationFilesAreNotASource():
    assert {"prompts.md", "llm/Cases.py", "llm/Requests.py"} <= evaluationFiles
    assert wordForms(["van"]) == {"van", " van", "Van", " Van", "VAN", " VAN"}


def testFfnPruningDropsTheLeastImportantUnits():
    down = np.array([[1.0, 2.0, 0.1, 1.0], [0.0, 1.0, 0.1, 1.0]], dtype=np.float32)
    keep, lost = chooseUnits(down, np.array([1.0, 1.0, 1.0, 0.0]), 2)
    assert keep.tolist() == [0, 1]  # unit 2 has tiny weights and unit 3 never fires
    assert 0 < lost < 0.01
