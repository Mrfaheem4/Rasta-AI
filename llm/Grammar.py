"""GBNF grammar for the dispatcher reply, built from the tool schemas.

A reply is `Thought: <one line>` and then either `Action: {"tool": ..., "args": {...}}` or
`Final: <one line>`. The tool name must be one of the known tools and each argument key one of that
tool's properties, so malformed JSON, unknown tools and invented argument names cannot be produced.
Values are any JSON value, so wrong values still reach the validator."""

from llm.ProjectTools import projectSpecs
from llm.Prompt import specToolNames
from llm.Tools import toolSpecs

jsonRules = r"""
value  ::= object | array | string | number | ("true" | "false" | "null") ws
object ::= "{" ws ( string ":" ws value ("," ws string ":" ws value)* )? "}" ws
array  ::= "[" ws ( value ("," ws value)* )? "]" ws
string ::= "\"" ( [^"\\\x7F\x00-\x1F] | "\\" (["\\bfnrt] | "u" [0-9a-fA-F]{4}) )* "\"" ws
number ::= ("-"? ([0-9] | [1-9] [0-9]{0,15})) ("." [0-9]+)? ([eE] [-+]? [0-9] [1-9]{0,15})? ws
ws     ::= | " " | "\n" [ \t]{0,20}
"""


def literal(text: str) -> str:
    return '"' + text.replace("\\", "\\\\").replace('"', '\\"') + '"'


def buildGrammar() -> str:
    specs = [*toolSpecs, *(spec for spec in projectSpecs if spec["name"] in specToolNames)]
    rules = []
    for index, spec in enumerate(specs):
        keys = " | ".join(literal(f'"{key}"') for key in spec["parameters"]["properties"]) or literal('""')
        rules.append(f"key{index} ::= {keys}")
        pair = f'key{index} ws ":" ws value'
        rules.append(f'args{index} ::= "{{" ws ( {pair} ( "," ws {pair} )* )? "}}"')
    names = " | ".join(
        f'{literal(chr(34) + spec["name"] + chr(34))} ", \\"args\\": " args{i}'
        for i, spec in enumerate(specs)
    )
    root = (
        'root ::= "Thought:" [^\\n]+ "\\n" ( "Action: {\\"tool\\": " ( '
        + names
        + ' ) "}" | "Final:" [^\\n]+ )'
    )
    return "\n".join([root, *rules, jsonRules.strip()]) + "\n"
