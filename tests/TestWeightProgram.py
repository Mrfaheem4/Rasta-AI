"""The weight rewrite that lets kept units stand in for removed ones."""

import pytest

torch = pytest.importorskip("torch")
pytest.importorskip("transformers")

from prune.WeightProgram import removeUnits  # noqa: E402


def testDuplicateUnitIsRemovedWithoutLoss():
    torch.manual_seed(0)
    hidden = torch.randn(500, 8)
    hidden[:, 7] = 2 * hidden[:, 3]
    down = torch.randn(5, 8)
    moment = hidden.T @ hidden / len(hidden)
    keep, rewritten = removeUnits(down, moment, 7, ridge=1e-6)
    assert len(keep) == 7 and ({3, 7} - set(keep.tolist()))
    assert torch.allclose(hidden[:, keep] @ rewritten.T, hidden @ down.T, atol=1e-2)


def testRewriteMatchesLeastSquares():
    torch.manual_seed(1)
    hidden = torch.randn(400, 12) @ torch.randn(12, 12)
    down = torch.randn(4, 12)
    keep, rewritten = removeUnits(down, hidden.T @ hidden / 400, 8, ridge=1e-9)
    best = torch.linalg.lstsq(hidden[:, keep], hidden @ down.T).solution.T
    assert torch.allclose(rewritten, best, atol=1e-2)
