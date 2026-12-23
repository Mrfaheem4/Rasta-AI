"""The rehearsed demo list: valid calls validate, and the refusals are rejected."""

from llm.DemoPrompts import demoPrompts, demoSamples, refusedPrompts
from llm.Tools import baseInstance
from llm.Validation import validateProjectCall


def testListHasTwentyDifferentRequestsUnderTwentySeconds():
    entries = demoPrompts + refusedPrompts
    assert len(entries) == len({text for text, *_ in entries}) == len(demoSamples()) == 20
    assert all(seconds <= 20 for *_, seconds in entries)


def testCallsValidateAndRefusalsDoNot():
    for text, tool, args, _ in demoPrompts:
        ok, problems, _ = validateProjectCall(tool, args, baseInstance())
        assert ok, (text, problems)
    for text, tool, args, _ in refusedPrompts:
        assert not validateProjectCall(tool, args, baseInstance())[0], text
