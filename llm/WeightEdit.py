from contextlib import contextmanager
from math import isfinite

# The 0.8B experiment used this contrast to suppress prose before the Action marker.
proseTokens = (" I", " First", " The", " Since", " To", " Let")


def deriveEdit(qwen):
    """Derive the direction and select a down projection using the loaded checkpoint."""
    textModel = qwen.model.model.language_model
    config = qwen.model.config.text_config
    weights = [layer.mlp.down_proj.weight for layer in textModel.layers]
    if len(weights) != config.num_hidden_layers or any(w.shape[0] != config.hidden_size for w in weights):
        raise ValueError("The Qwen decoder projections do not match the text config")

    def tokenId(piece):
        return qwen.tokenizer.encode(piece, add_special_tokens=False)[0]

    with qwen.torch.no_grad():
        output = qwen.model.get_output_embeddings().weight
        direction = output[[tokenId(piece) for piece in proseTokens]].float().mean(dim=0)
        direction -= output[tokenId("\n")].float()
        direction *= textModel.norm.weight.float() + 1
        norm = float(direction.norm())
        if not isfinite(norm) or norm == 0:
            raise ValueError("The Qwen output contrast has no usable direction")
        direction /= norm

        def projectionRatio(index):
            weight = weights[index].float()
            return float((direction @ weight).norm() / weight.norm().clamp_min(1e-12))

        index = max(range(len(weights)), key=projectionRatio)
    return index, weights[index], direction


@contextmanager
def projectedWeights(torch, weight, direction, alpha):
    """Temporarily apply W' = W - alpha * u (u^T W) for a unit direction u."""
    with torch.no_grad():
        original = weight.detach().clone()
        w = original.float()
        weight.copy_(w - alpha * torch.outer(direction, direction @ w))
    try:
        yield
    finally:
        with torch.no_grad():
            weight.copy_(original)
