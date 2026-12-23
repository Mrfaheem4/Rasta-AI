from types import SimpleNamespace

import numpy as np
import pytest

from llm.Cases import buildCases
from llm.WeightEdit import alphaSweep, downProjections, projectedWeights, projectOut, tuningSplit


def unitAndWeight(seed=0, hidden=8, inner=5):
    rng = np.random.default_rng(seed)
    u = rng.normal(size=hidden)
    return u / np.linalg.norm(u), rng.normal(size=(hidden, inner))


@pytest.mark.parametrize("alpha", [0.0, 0.25, 0.5, 1.0])
def testProjectionScalesOnlyTheDirection(alpha):
    u, w = unitAndWeight()
    edited = projectOut(w, u, alpha)
    assert np.allclose(u @ edited, (1 - alpha) * (u @ w))
    orthogonal = np.eye(len(u)) - np.outer(u, u)
    assert np.allclose(orthogonal @ edited, orthogonal @ w)


def testFullEditRemovesDirection():
    u, w = unitAndWeight(1)
    assert np.allclose(u @ projectOut(w, u, 1.0), 0)


class Owner:
    resets = 0

    def resetCache(self):
        self.resets += 1


def testContextRestoresExactWeightsAndResetsCache():
    u, w = unitAndWeight(2)
    original, owner = w.copy(), Owner()
    with projectedWeights(w, u, 0.5, owner=owner):
        assert np.allclose(w, projectOut(original, u, 0.5))
    assert np.array_equal(w, original) and owner.resets == 2


def testTorchMatchesNumpy():
    torch = pytest.importorskip("torch")
    u, w = unitAndWeight(3)
    weight = torch.tensor(w, dtype=torch.float32)
    original = weight.clone()
    with projectedWeights(weight, torch.tensor(u, dtype=torch.float32), 0.5):
        assert np.allclose(weight.numpy(), projectOut(w, u, 0.5), atol=1e-5)
    assert torch.equal(weight, original)


def fakeModel(layers, hidden, configHidden=None, configLayers=None):
    layer = SimpleNamespace(mlp=SimpleNamespace(down_proj=SimpleNamespace(weight=np.zeros((hidden, 3)))))
    textConfig = SimpleNamespace(num_hidden_layers=configLayers or layers, hidden_size=configHidden or hidden)
    language = SimpleNamespace(layers=[layer] * layers)
    return SimpleNamespace(
        config=SimpleNamespace(text_config=textConfig), model=SimpleNamespace(language_model=language)
    )


def testDownProjectionsReadTheConfig():
    assert len(downProjections(fakeModel(4, 6))) == 4
    with pytest.raises(ValueError):
        downProjections(fakeModel(4, 6, configHidden=7))
    with pytest.raises(ValueError):
        downProjections(fakeModel(4, 6, configLayers=5))


def testTuningSplitKeepsHeldOutCasesOut():
    cases = buildCases("all")
    tuning, heldOut = tuningSplit(cases)
    assert len(tuning) == 10 + 7 + 20 and len(tuning) + len(heldOut) == len(cases)
    assert {case.suite for case in tuning} == {"oel", "project", "teacher"}
    assert not {case.id for case in tuning} & {case.id for case in heldOut}


def testAlphaSweepPicksGentlestBest():
    scores = {0.0: 3, 0.25: 6, 0.5: 6, 1.0: 4}
    rows, best = alphaSweep(lambda alpha: (scores[alpha], 10))
    assert [row[0] for row in rows] == [0.0, 0.25, 0.5, 1.0] and best == 0.25
    _, best = alphaSweep(lambda alpha: (9 if alpha == 0 else 1, 10))
    assert best == 0.25  # the baseline is never chosen
