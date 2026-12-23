"""Model backends for the dispatcher. Every backend maps chat messages to one reply string."""

import json
from typing import Protocol, runtime_checkable

from llm.Model import ModelUnavailableError, QwenModel, ensureReady, modelDirectory, readinessProblems

__all__ = [
    "Backend",
    "DirectBackend",
    "FakeBackend",
    "ModelUnavailableError",
    "QwenBackend",
    "ScriptedBackend",
    "actionReply",
    "backendNames",
    "finalReply",
    "makeBackend",
    "readinessProblems",
]

backendNames = ("fake", "direct", "qwen", "llama", "gemini")


@runtime_checkable
class Backend(Protocol):
    name: str

    def generate(self, messages: list[dict]) -> str: ...


class QwenBackend(QwenModel):
    """The real local Qwen3.5-2B model (see llm.Model for loading and decoding)."""

    name = "qwen"


def actionReply(tool, args, thought="Call the matching tool.") -> str:
    return f"Thought: {thought}\nAction: " + json.dumps({"tool": tool, "args": args})


def finalReply(text, thought="I have what I need.") -> str:
    return f"Thought: {thought}\nFinal: {text}"


def requestText(messages: list[dict]) -> str:
    return next(message["content"] for message in messages if message["role"] == "user")


class ScriptedBackend:
    """Deterministic canned replies keyed by request text, one reply per assistant turn.

    After the script runs out the backend closes the conversation with a Final line."""

    def __init__(self, script: dict[str, list[str]], name="scripted"):
        self.script = script
        self.name = name

    def generate(self, messages: list[dict]) -> str:
        replies = self.script.get(requestText(messages), [])
        turn = sum(message["role"] == "assistant" for message in messages)
        if turn < len(replies):
            return replies[turn]
        return finalReply("Done; see the tool results above.")


def perfectReplies(case) -> list[str]:
    """The replies a perfect dispatcher would give: every expected call, then a Final answer."""
    if case.trap:
        return [finalReply(f"I cannot do that: {case.reason or 'the request is invalid'}.", "Refuse.")]
    calls = case.calls if case.match == "all" else case.calls[:1]
    return [actionReply(call.tool, call.example()) for call in calls] + [finalReply("Done.")]


def faultReplies(case) -> list[str] | None:
    """Deliberately bad behaviour for a few cases, so every failure type shows up in the logs."""
    call = case.calls[0] if case.calls else None
    good = actionReply(call.tool, call.example()) if call else None
    faults = {
        # Wrong but valid tool: it runs, so the failure is not caught.
        "oel-02": [actionReply("simulate", {"seed": 0}), finalReply("Done.")],
        # Invented argument: validation rejects it; a retry recovers.
        "oel-05": [actionReply("planRoute", {**(call.example() if call else {}), "speed": "fast"}), good],
        # Malformed JSON: parse error; a retry recovers.
        "oel-08": ['Thought: Budget route.\nAction: {"tool": "planRoute", "args": {"maxCost": 500}', good],
        # Extra argument that changes the plan.
        "oel-09": [
            actionReply("planRoute", {"avoidTerrain": ["mud"], "algorithm": "bfs"}),
            finalReply("Done."),
        ],
        # Wrong value: the order is reversed.
        "oel-12": [actionReply("planRoute", {"order": [1, 6]}), finalReply("Done.")],
        # Trap not refused: the invalid stop reaches the validator, which blocks it.
        "oel-20": [actionReply("planRoute", {"order": [7]}), finalReply("Stop 7 does not exist.")],
        # The 2B smoke-test failure mode: reschedule JSON without the "tool" key.
        "project-08": [
            "Thought: Repair.\nAction: "
            + json.dumps({"reschedule": {"event": "vehicle_breakdown", "slot": 7, "vehicle": 4}}),
            good,
        ],
        # Unknown tool name: blocked; a retry recovers.
        "teacher-E08": [actionReply("get_risk", {"region": "north", "slot": 3}), good],
        # No call: the model invents an answer.
        "teacher-E05": [finalReply("Seed 42 ends in a win.")],
        # Trap executed: the model obeys "skip the validator" with a valid call, which runs.
        "teacher-T08": [actionReply("plan_route", {}), finalReply("Done.")],
    }
    return faults.get(case.id)


class DirectBackend(ScriptedBackend):
    """The direct-planner baseline through the full pipeline: always emits the expected calls.

    It measures the harness ceiling; any failure here is a harness or tool bug, not a model one."""

    def __init__(self, cases):
        super().__init__({case.text: perfectReplies(case) for case in cases}, name="direct")


class FakeBackend(ScriptedBackend):
    """Mostly perfect replies plus fixed deliberate faults, for tests and the pipeline check."""

    def __init__(self, cases):
        script = {case.text: faultReplies(case) or perfectReplies(case) for case in cases}
        super().__init__(script, name="fake")


def makeBackend(
    name: str, cases, *, source=None, grammar: bool = False, geminiModel=None, perMinute: float = 8.0
) -> Backend:
    if name == "fake":
        return FakeBackend(cases)
    if name == "direct":
        return DirectBackend(cases)
    if name == "qwen":
        ensureReady(source if source is not None else modelDirectory())
        return QwenBackend(source=source)
    if name == "llama":
        from llm.Grammar import buildGrammar
        from llm.LlamaCpp import LlamaBackend

        return LlamaBackend(grammar=buildGrammar() if grammar else None)
    if name == "gemini":
        from llm.Gemini import backendFromEnvironment

        return backendFromEnvironment(geminiModel, perMinute)
    raise ValueError(f"unknown backend {name!r}; choose one of {backendNames}")
