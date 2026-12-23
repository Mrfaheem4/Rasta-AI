import math

from llm.Tools import toolSpecs


def specFor(name):
    return next((spec for spec in toolSpecs if spec["name"] == name), None)


def checkValue(key, value, schema, *, strict=False):
    """Type and enum checks for one argument. Returns (coercedValue, errors)."""
    kind = schema["type"]
    if not strict and kind == "integer" and isinstance(value, str) and value.strip().lstrip("-").isdigit():
        value = int(value)
    if (
        not strict
        and kind == "string"
        and isinstance(value, str)
        and "enum" in schema
        and value.lower() in schema["enum"]
    ):
        value = value.lower()
    if kind == "integer":
        ok = isinstance(value, int) and not isinstance(value, bool)
    elif kind == "number":
        ok = (
            isinstance(value, (int, float))
            and not isinstance(value, bool)
            and (not isinstance(value, float) or math.isfinite(value))
        )
    elif kind == "string":
        ok = isinstance(value, str)
    elif kind == "boolean":
        ok = isinstance(value, bool)
    else:
        ok = isinstance(value, list)
    if not ok:
        return value, [f"argument {key!r} must be {kind}, got {value!r}"]
    if "enum" in schema and value not in schema["enum"]:
        return value, [f"argument {key!r} must be one of {schema['enum']}, got {value!r}"]
    if kind != "array":
        return value, []
    errors = []
    if len(value) < schema.get("minItems", 0) or len(value) > schema.get("maxItems", 10**9):
        errors.append(f"argument {key!r} has the wrong number of items: {value!r}")
    if schema.get("uniqueItems") and len(set(map(str, value))) != len(value):
        errors.append(f"argument {key!r} must not repeat items")
    coerced = []
    for item in value:
        fixedItem, itemErrors = checkValue(key, item, schema["items"], strict=strict)
        coerced.append(fixedItem)
        errors += itemErrors
    return coerced, errors


def semanticErrors(key, value, instance) -> list[str]:
    count = len(instance.stops)
    if key in ("order", "fromStop", "toStop"):
        numbers = value if isinstance(value, list) else [value]
        bad = [n for n in numbers if not 1 <= n <= count]
        if bad:
            return [f"stop {bad[0]} does not exist; stops are numbered 1..{count}"]
    if key == "start":
        rows, cols = instance.grid.shape
        r, c = value
        if not (0 <= r < rows and 0 <= c < cols):
            return [f"start {value} is outside the {rows}x{cols} grid"]
        if instance.grid[r, c] < 0:
            return [f"start {value} is a blocked cell"]
    if key == "maxCost" and value <= 0:
        return ["maxCost must be positive"]
    if key == "steps" and value < 1:
        return ["steps must be at least 1"]
    return []


def validateCall(name, args, instance):
    """Returns (ok, errors, fixedArgs). Errors are readable strings for the LLM's Observation."""
    spec = specFor(name)
    if spec is None:
        known = [s["name"] for s in toolSpecs]
        return False, [f"unknown tool {name!r}; available tools are {known}"], {}
    if not isinstance(args, dict):
        return False, ["args must be a JSON object"], {}
    schema = spec["parameters"]
    props = schema["properties"]
    errors = [
        f"invented argument {key!r}; allowed arguments are {sorted(props)}"
        for key in args
        if key not in props
    ]
    errors += [f"missing required argument {key!r}" for key in schema["required"] if key not in args]
    fixed = {}
    for key, value in args.items():
        if key not in props:
            continue
        coerced, problems = checkValue(key, value, props[key])
        fixed[key] = coerced
        errors += problems
        if not problems:
            errors += semanticErrors(key, coerced, instance)
    return not errors, errors, fixed


def validateProjectCall(name, args, instance):
    from llm.ProjectTools import projectSpecs

    spec = next((item for item in projectSpecs if item["name"] == name), None)
    if spec is None:
        return False, ["unknown_tool: invalid project tool"], {}
    if not isinstance(args, dict):
        return False, ["invalid_type: args must be an object"], {}
    schema = spec["parameters"]
    properties = schema["properties"]
    errors = [f"invented_argument: {key}" for key in args if key not in properties]
    errors.extend(f"missing_argument: {key}" for key in schema["required"] if key not in args)
    fixed = {}
    for key, value in args.items():
        if key not in properties:
            continue
        value, problems = checkValue(key, value, properties[key], strict=True)
        if problems:
            errors.extend(f"invalid_value: {problem}" for problem in problems)
            continue
        fixed[key] = value
        errors.extend(f"invalid_{key}: {error}" for error in semanticErrors(key, value, instance))
        if key in ("slot", "riskSlot") and not 0 <= value < instance.project.horizonSlots:
            errors.append("invalid_slot: slot is outside the scheduling horizon")
        if key == "vehicle" and not 0 <= value < instance.project.fleetSize:
            errors.append("invalid_vehicle: vehicle does not exist")
        if key == "parcelId" and not 0 <= value < instance.project.parcelsPerDay:
            errors.append("invalid_parcel: parcel does not exist")
        if key == "seed" and value < 0:
            errors.append("invalid_seed: seed must be non-negative")
        if key == "slots" and not 1 <= value <= instance.project.horizonSlots:
            errors.append("invalid_duration: slots must fit the scheduling horizon")
        if key == "count" and not 1 <= value <= instance.project.parcelsPerDay:
            errors.append("invalid_count: rush count must fit the daily parcel limit")
        if key == "parcelClass" and value not in ("standard", *instance.project.specialClasses):
            errors.append("invalid_class: no vehicle supports that parcel class")
    if name == "reschedule" and "event" in fixed:
        eventKeys = {
            "vehicle_breakdown": {"vehicle"},
            "depot_outage": {"slots"},
            "rush_parcel": {"count", "parcelClass"},
            "priority": {"parcelId"},
        }[fixed["event"]]
        errors.extend(f"missing_argument: {key}" for key in sorted(eventKeys - args.keys()))
        errors.extend(
            f"invalid_event_argument: {key}" for key in sorted(args.keys() - eventKeys - {"event", "slot"})
        )
    return not errors, errors, fixed


numberWords = {
    word: number
    for number, word in enumerate(
        "zero one two three four five six seven eight nine ten eleven twelve".split()
    )
}
numberWords.update(once=1, twice=2, both=2, pair=2, single=1, first=1, second=2, third=3)
ungroundedSkip = {"start"}  # coordinates may be described in words ("top-left corner")


def numbersInText(text: str) -> set[int]:
    import re

    found = {int(token) for token in re.findall(r"\d+", text)}
    for low, high in re.findall(r"(\d+)\s*(?:to|-|through)\s*(\d+)", text):
        found |= set(range(int(low), int(high) + 1))
    found |= {numberWords[token] for token in re.findall(r"[a-z]+", text.lower()) if token in numberWords}
    return found


def integersIn(value) -> list[int]:
    if isinstance(value, bool):
        return []
    if isinstance(value, int):
        return [value]
    if isinstance(value, (list, tuple)):
        return [number for item in value for number in integersIn(item)]
    return []


def groundingProblems(args: dict, requestText: str, name: str | None = None) -> list[str]:
    """Integer values the model chose that the request never mentions (0 and 1 are always allowed).

    A seed, slot, vehicle or stop that is in no digit or number word of the request was made up,
    even when it is valid on its own, so the call is refused instead of run."""
    import re

    mentioned = numbersInText(requestText)
    problems = []
    if name == "simulate" and not re.search(
        r"simulat|episode|\brun\b|\bruns\b|\bday\b|\bseed|disrupt|play|what happens", requestText.lower()
    ):
        problems.append("ungrounded_tool: the request does not ask for a simulation; ask the user or refuse")
    for key, value in args.items():
        if key in ungroundedSkip:
            continue
        missing = sorted({number for number in integersIn(value) if number > 1 and number not in mentioned})
        if missing:
            problems.append(
                f"ungrounded_value: {key} {missing} is not in the request; leave it out or ask the user"
            )
    return problems
