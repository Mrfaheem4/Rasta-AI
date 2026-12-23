"""Gradient-free weight edit for the dispatcher model (Takehi et al. style).

The edit removes a faulty output direction u from one MLP down projection:
    W' = W - alpha * u (u^T W)
For a unit u this scales the component of every output column along u by (1 - alpha) and
leaves the orthogonal part unchanged. The math helpers work on numpy arrays and torch tensors;
the model helpers read layer count and hidden size from the loaded config instead of hard-coding
a checkpoint size."""

from contextlib import contextmanager
from math import isfinite

# The 0.8B experiment used this contrast to suppress prose before the Action marker.
proseTokens = (" I", " First", " The", " Since", " To", " Let")
alphaGrid = (0.25, 0.5, 1.0)


def projectOut(weight, direction, alpha):
    """Return W - alpha * u (u^T W) for weight W (hidden x inner) and unit direction u (hidden)."""
    return weight - alpha * direction[:, None] * (direction @ weight)[None, :]


def isTorch(value) -> bool:
    return type(value).__module__.startswith("torch")


@contextmanager
def projectedWeights(weight, direction, alpha, owner=None):
    """Temporarily apply the edit in place and restore the exact original values afterwards.

    owner.resetCache() runs on entry and exit, because cached activations (for example a system
    prompt KV cache) depend on the weights."""
    if isTorch(weight):
        import torch

        with torch.no_grad():
            original = weight.detach().clone()
            u = direction.to(device=weight.device, dtype=torch.float32)
            weight.copy_(projectOut(original.float(), u, alpha).to(weight.dtype))
    else:
        original = weight.copy()
        weight[...] = projectOut(original.astype(float), direction, alpha)
    if owner is not None:
        owner.resetCache()
    try:
        yield weight
    finally:
        if isTorch(weight):
            import torch

            with torch.no_grad():
                weight.copy_(original)
        else:
            weight[...] = original
        if owner is not None:
            owner.resetCache()


def textConfig(model):
    config = model.config
    return getattr(config, "text_config", None) or config


def decoderModule(model):
    """The decoder stack, for text-only and multimodal checkpoints alike."""
    for path in ("model.language_model", "language_model.model", "language_model", "model"):
        module = model
        for part in path.split("."):
            module = getattr(module, part, None)
            if module is None:
                break
        if module is not None and hasattr(module, "layers"):
            return module
    raise ValueError("could not find the decoder layers of this model")


def downProjections(model):
    config = textConfig(model)
    weights = [layer.mlp.down_proj.weight for layer in decoderModule(model).layers]
    if len(weights) != config.num_hidden_layers or any(w.shape[0] != config.hidden_size for w in weights):
        raise ValueError("the MLP down projections do not match the text config")
    return weights


def normScale(norm):
    """RMSNorm gain. Qwen3.5-style norms store weight - 1 (centred near 0); others store the gain."""
    weight = norm.weight.float()
    return weight + 1 if abs(float(weight.mean())) < 0.5 else weight


def projectionRatio(weight, direction) -> float:
    w = weight.float()
    return float((direction @ w).norm() / w.norm().clamp_min(1e-12))


def deriveEdit(qwen):
    """Derive u from the output embeddings and pick the down projection most aligned with it.

    qwen needs .model (a transformers model) and .tokenizer. Returns (layer index, weight, u)."""
    import torch

    model = qwen.model
    weights = downProjections(model)

    def tokenId(piece):
        return qwen.tokenizer.encode(piece, add_special_tokens=False)[0]

    with torch.no_grad():
        output = model.get_output_embeddings().weight
        direction = output[[tokenId(piece) for piece in proseTokens]].float().mean(dim=0)
        direction -= output[tokenId("\n")].float()
        direction *= normScale(decoderModule(model).norm).to(direction.device)
        norm = float(direction.norm())
        if not isfinite(norm) or norm == 0:
            raise ValueError("the output contrast has no usable direction")
        direction /= norm
        index = max(range(len(weights)), key=lambda i: projectionRatio(weights[i], direction))
    return index, weights[index], direction


def tuningSplit(cases):
    """Tune on every other case of each request set; the rest is held out.

    The same split serves the prompt changes and the weight edit: a case whose wording or failure
    was looked at while tuning belongs to the tuning half, and only the held-out half is unbiased."""
    tuning = []
    for suite in dict.fromkeys(case.suite for case in cases):
        tuning += [case for case in cases if case.suite == suite][::2]
    chosen = {case.id for case in tuning}
    return tuning, [case for case in cases if case.id not in chosen]


def alphaSweep(evaluate, alphas=alphaGrid):
    """evaluate(alpha) -> (passed, total). Alpha 0 is the unedited baseline and is never chosen.

    Returns (rows, best alpha); ties go to the smallest alpha, the gentlest edit."""
    rows = [(alpha, *evaluate(alpha)) for alpha in (0.0, *alphas)]
    best = max(rows[1:], key=lambda row: (row[1], -row[0]))[0]
    return rows, best
