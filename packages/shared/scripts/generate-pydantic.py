#!/usr/bin/env python3
"""
Code generation script to create Python Pydantic models from TypeScript types.
This ensures Constitution VI compliance: Shared types as single source of truth.
"""

import json
import os
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

# Add the schemas directory to path
SCHEMAS_DIR = Path(__file__).parent.parent / "src" / "schemas"
OUTPUT_DIR = Path(__file__).parent.parent.parent.parent / "packages" / "backend" / "src" / "harness" / "shared_types"

# Type mapping from JSON Schema to Python
TYPE_MAPPING = {
    "string": "str",
    "integer": "int",
    "number": "float",
    "boolean": "bool",
    "array": "List",
    "object": "Dict[str, Any]",
}

PYDANTIC_IMPORTS = """from __future__ import annotations
from typing import Any, Dict, List, Optional, Union, Literal
from pydantic import BaseModel, Field, field_validator
from enum import Enum
import uuid
from datetime import datetime

"""

def to_pascal_case(snake_str: str) -> str:
    return ''.join(word.capitalize() for word in snake_str.split('_'))

def to_snake_case(camel_str: str) -> str:
    result = []
    for i, c in enumerate(camel_str):
        if c.isupper() and i > 0:
            result.append('_')
        result.append(c.lower())
    return ''.join(result)

def generate_enum(name: str, values: List[str]) -> str:
    lines = [f"class {name}(str, Enum):"]
    for val in values:
        const_name = val.upper().replace('-', '_').replace('.', '_')
        lines.append(f"    {const_name} = '{val}'")
    return '\n'.join(lines)

def generate_model(name: str, schema: Dict[str, Any], definitions: Dict[str, Any], generated: set) -> str:
    if name in generated:
        return ""
    generated.add(name)

    props = schema.get("properties", {})
    required = schema.get("required", [])

    lines = [f"class {name}(BaseModel):"]

    for prop_name, prop_schema in props.items():
        python_type = schema_type_to_python(prop_schema, definitions, generated)
        field_name = to_snake_case(prop_name)
        is_required = prop_name in required

        if is_required:
            lines.append(f"    {field_name}: {python_type} = Field(..., alias='{prop_name}')")
        else:
            lines.append(f"    {field_name}: Optional[{python_type}] = Field(default=None, alias='{prop_name}')")

    lines.append("")
    lines.append("    class Config:")
    lines.append("        populate_by_name = True")
    lines.append("        use_enum_values = True")
    lines.append("")

    return '\n'.join(lines)

def schema_type_to_python(schema: Dict[str, Any], definitions: Dict[str, Any], generated: set) -> str:
    # Handle $ref
    if "$ref" in schema:
        ref = schema["$ref"]
        if ref.startswith("#/definitions/"):
            def_name = ref.split("/")[-1]
            pascal_name = to_pascal_case(def_name)
            if def_name in definitions:
                generate_model(pascal_name, definitions[def_name], definitions, generated)
            return pascal_name
        return "Any"

    # Handle enum
    if "enum" in schema:
        enum_name = f"Enum_{hash(str(schema['enum'])) & 0xffffffff:08x}"
        return enum_name

    # Handle const
    if "const" in schema:
        return f"Literal[{json.dumps(schema['const'])}]"

    # Handle type
    schema_type = schema.get("type")

    if schema_type == "array":
        items = schema.get("items", {})
        item_type = schema_type_to_python(items, definitions, generated)
        return f"List[{item_type}]"

    if schema_type == "object":
        if "properties" in schema:
            # Inline object - generate anonymous type name
            anon_name = f"Inline_{hash(str(schema)) & 0xffffffff:08x}"
            generate_model(anon_name, schema, definitions, generated)
            return anon_name
        return "Dict[str, Any]"

    if schema_type == "string":
        if "format" in schema:
            if schema["format"] == "date-time":
                return "datetime"
            if schema["format"] == "uri":
                return "str"
        return "str"

    if schema_type in ("integer", "number"):
        return "int" if schema_type == "integer" else "float"

    if schema_type == "boolean":
        return "bool"

    if "anyOf" in schema or "oneOf" in schema:
        types = [schema_type_to_python(s, definitions, generated) for s in (schema.get("anyOf") or schema.get("oneOf"))]
        return f"Union[{', '.join(types)}]"

    if "allOf" in schema:
        types = [schema_type_to_python(s, definitions, generated) for s in schema["allOf"]]
        return f"Union[{', '.join(types)}]"

    return "Any"

def process_schema_file(schema_path: Path, output_name: str):
    with open(schema_path) as f:
        schema = json.load(f)

    definitions = schema.get("definitions", {})
    generated = set()
    output_lines = [PYDANTIC_IMPORTS]

    # Generate enums first
    for def_name, def_schema in definitions.items():
        if "enum" in def_schema:
            enum_name = to_pascal_case(def_name)
            output_lines.append(generate_enum(enum_name, def_schema["enum"]))
            output_lines.append("")
            generated.add(enum_name)

    # Generate main model
    main_name = to_pascal_case(output_name.replace(".schema", "").replace("-", "_"))
    output_lines.append(generate_model(main_name, schema, definitions, generated))

    # Generate remaining definitions
    for def_name, def_schema in definitions.items():
        if "enum" not in def_schema:
            pascal_name = to_pascal_case(def_name)
            if pascal_name not in generated:
                output_lines.append(generate_model(pascal_name, def_schema, definitions, generated))

    output = '\n'.join(output_lines)
    output_file = OUTPUT_DIR / f"{output_name.replace('.schema', '').replace('-', '_')}.py"
    output_file.parent.mkdir(parents=True, exist_ok=True)
    output_file.write_text(output)
    print(f"Generated: {output_file}")

def main():
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    # Process each schema file
    schema_files = [
        ("graph.schema.json", "graph"),
        ("config.schema.json", "config"),
        ("protocol-messages.json", "protocol"),
    ]

    for schema_file, output_name in schema_files:
        schema_path = SCHEMAS_DIR / schema_file
        if schema_path.exists():
            process_schema_file(schema_path, output_name)
        else:
            print(f"Warning: {schema_path} not found", file=sys.stderr)

    # Create __init__.py
    init_content = '''"""
Auto-generated Pydantic models from TypeScript shared types.
DO NOT EDIT MANUALLY - Run generate-pydantic.py to regenerate.
"""
from .graph import *
from .config import *
from .protocol import *

__all__ = [
    *graph.__all__,
    *config.__all__,
    *protocol.__all__,
]
'''
    (OUTPUT_DIR / "__init__.py").write_text(init_content)
    print("Generated __init__.py")
    print("Done!")

if __name__ == "__main__":
    main()