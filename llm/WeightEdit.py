import copy

import torch

from llm.Dispatcher import systemPrompt
from llm.Model import QwenModel

practiceRambleContexts = [
    (
        "Find the lowest-cost route to deliver all parcels.",
        "Thought: I need to find the lowest-cost route to deliver all stops.",
    ),
    (
        "Plan a delivery route using greedy search.",
        "Thought: I need to plan a delivery route using greedy search.",
    ),
]

practiceStuffContexts = [
    (
        "Find the lowest-cost route to deliver all parcels.",
        "Thought: I need to find the lowest-cost route to deliver all stops.\n"
        'Action: {"tool": "planRoute", "args":',
    ),
    (
        "Plan a delivery route using greedy search.",
        "Thought: I need to plan a delivery route using greedy search.\n"
        'Action: {"tool": "planRoute", "args": {"algorithm": "greedy',
    ),
    (
        "Plan a route avoiding grass terrain.",
        "Thought: I need to plan a route avoiding grass terrain.\n"
        'Action: {"tool": "planRoute", "args": {"avoidTerrain": ["grass"',
    ),
    (
        "Deliver stop 1 first within a cost budget of 650.",
        "Thought: I need to deliver stop 1 first within 650.\n"
        'Action: {"tool": "planRoute", "args": {"order": [1], "maxCost": 650',
    ),
]

practiceAlgoContexts = [
    (
        "Deliver stop 1 first within a cost budget of 650.",
        'Thought: Deliver stop 1 first.\nAction: {"tool": "planRoute", "args": {"algorithm": "',
    ),
    (
        "Plan a route avoiding grass terrain.",
        'Thought: Avoid grass terrain.\nAction: {"tool": "planRoute", "args": {"algorithm": "',
    ),
]


def firstTokenId(model: QwenModel, piece: str) -> int:
    return model.tokenizer.encode(piece, add_special_tokens=False)[0]


def orthogonalize(vectors: list[torch.Tensor]) -> list[torch.Tensor]:
    basis: list[torch.Tensor] = []
    for vec in vectors:
        u = vec.float().clone()
        for prev in basis:
            u = u - torch.dot(u, prev) * prev
        u = u / (u.norm() + 1e-12)
        basis.append(u)
    return basis


def projectColumns(
    weight: torch.Tensor,
    direction: torch.Tensor,
    alpha: float,
    topColumns: int | None = None,
) -> int:
    """In-place gradient-free edit W' = W - alpha * u (u^T W) on MLP down_proj output columns."""
    with torch.no_grad():
        u = direction.to(device=weight.device, dtype=torch.float32)
        u = u / (u.norm() + 1e-12)
        w = weight.float()
        proj = u @ w
        if topColumns is None or topColumns >= w.shape[1]:
            updated = w - alpha * torch.outer(u, proj)
            changed = w.shape[1]
        else:
            cols = torch.topk(proj.abs(), k=topColumns).indices
            updated = w.clone()
            updated[:, cols] -= alpha * torch.outer(u, proj[cols])
            changed = int(cols.numel())
        weight.copy_(updated.to(weight.dtype))
    return changed


def snapshotWeights(model: QwenModel) -> dict[int, torch.Tensor]:
    return {i: layer.mlp.down_proj.weight.detach().clone() for i, layer in enumerate(model.mlpLayers())}


def restoreWeights(model: QwenModel, snapshot: dict[int, torch.Tensor]) -> None:
    layers = model.mlpLayers()
    with torch.no_grad():
        for i, saved in snapshot.items():
            layers[i].mlp.down_proj.weight.copy_(saved)
    model.bumpVersion()


def traceLayerAlignments(
    model: QwenModel,
    direction: torch.Tensor,
    contexts: list[tuple[str, str]],
) -> dict[int, float]:
    sysText = systemPrompt()
    prefixIds, baseCache = model.systemPrefixCache(sysText)
    layers = model.mlpLayers()
    u = direction.to(device=model.device, dtype=torch.float32)
    u = u / (u.norm() + 1e-12)
    captured: dict[int, torch.Tensor] = {}
    hooks = [
        layers[i].mlp.register_forward_hook(
            lambda _mod, _inp, out, idx=i: captured.__setitem__(idx, out.detach().float())
        )
        for i in range(len(layers))
    ]
    totals = {i: 0.0 for i in range(len(layers))}
    try:
        for query, partial in contexts:
            prompt = model.formatPrompt(
                [{"role": "system", "content": sysText}, {"role": "user", "content": query}]
            )
            ids = model.tokenizer.encode(prompt + partial, add_special_tokens=False)
            inp = torch.tensor([ids[len(prefixIds) :]], dtype=torch.long, device=model.device)
            with torch.no_grad():
                model.model(input_ids=inp, cache=copy.deepcopy(baseCache), use_cache=True, logits_to_keep=1)
            for i in range(len(layers)):
                totals[i] += float(captured[i][0, -1, :] @ u) / len(contexts)
    finally:
        for hook in hooks:
            hook.remove()
    return totals


def faultyDirections(model: QwenModel) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
    emb = model.unembeddingMatrix()

    def tok(piece: str) -> int:
        return firstTokenId(model, piece)

    rawRamble = emb[[tok(s) for s in (" I", " First", " The", " Since", " To")]].mean(dim=0) - emb[tok("\n")]
    rawStuff = emb[[tok('",'), tok("],")]].mean(dim=0) - emb[[tok('"}}'), tok("}}"), tok("{}")]].mean(dim=0)
    rawAlgo = emb[tok("bfs")] - emb[tok("astar")]
    uRamble, uStuff, uAlgo = orthogonalize([rawRamble, rawStuff, rawAlgo])
    return uRamble, uStuff, uAlgo


def applyDispatcherEdit(
    model: QwenModel,
    alphaRamble: float = 1.8,
    alphaStuff: float = 1.5,
    alphaAlgo: float = 5.5,
    minLayer: int = 16,
    maxLayer: int = 22,
    topColumns: int | None = None,
) -> dict:
    before = snapshotWeights(model)
    uRamble, uStuff, uAlgo = faultyDirections(model)
    alignRamble = traceLayerAlignments(model, uRamble, practiceRambleContexts)
    alignStuff = traceLayerAlignments(model, uStuff, practiceStuffContexts)
    alignAlgo = traceLayerAlignments(model, uAlgo, practiceAlgoContexts)
    layers = model.mlpLayers()
    specs = [
        ("ramble", uRamble, alignRamble, 0.02, alphaRamble, minLayer),
        ("stuff", uStuff, alignStuff, 0.02, alphaStuff, minLayer),
        ("algo", uAlgo, alignAlgo, 0.05, alphaAlgo, max(minLayer, 21)),
    ]
    editedLayers: set[int] = set()
    for _name, vec, aligns, threshold, alpha, startLayer in specs:
        if alpha == 0.0:
            continue
        for idx, score in aligns.items():
            if startLayer <= idx <= maxLayer and score > threshold:
                projectColumns(layers[idx].mlp.down_proj.weight, vec, alpha, topColumns=topColumns)
                editedLayers.add(idx)
    model.bumpVersion()
    layerRows = []
    relFrobs = []
    changedWeights = 0
    for idx in range(len(layers)):
        w0 = before[idx].float()
        w1 = layers[idx].mlp.down_proj.weight.detach().float()
        diff = float((w1 - w0).norm() / (w0.norm() + 1e-12))
        isEdited = idx in editedLayers
        if isEdited:
            relFrobs.append(diff)
            cols = w1.shape[1] if topColumns is None else min(topColumns, w1.shape[1])
            changedWeights += w1.shape[0] * cols
        layerRows.append(
            (
                idx,
                alignRamble[idx],
                alignStuff[idx],
                alignAlgo[idx],
                isEdited,
                100.0 * diff,
            )
        )
    return {
        "editedLayers": sorted(editedLayers),
        "changedWeights": changedWeights,
        "changedPct": 100.0 * changedWeights / model.parameterCount(),
        "meanRelFrobPct": 100.0 * sum(relFrobs) / max(1, len(relFrobs)),
        "layerRows": layerRows,
    }
