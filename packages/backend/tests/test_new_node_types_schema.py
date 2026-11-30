"""Backend schema parity for the additive node types and handles."""

from harness.graph.ports import check_handle_compatibility
from harness.graph.schema import GraphDefinition
from harness.graph.validation import GraphValidator


def test_accepts_new_node_types_and_dynamic_ports() -> None:
    graph = GraphDefinition(
        **{
            "id": "g",
            "name": "New types",
            "version": 4,
            "nodes": [
                {
                    "id": "fan",
                    "type": "array-fanout",
                    "position": {"x": 0, "y": 0},
                    "config": {"itemType": "string", "maxConcurrency": 2},
                },
                {
                    "id": "app",
                    "type": "text-append",
                    "position": {"x": 100, "y": 0},
                    "config": {"separator": ""},
                    "fanoutGroup": "g1",
                },
                {
                    "id": "v",
                    "type": "verification",
                    "position": {"x": 200, "y": 0},
                    "config": {},
                    "dynamicPorts": {
                        "outputs": [{"id": "option-a", "name": "Yes", "type": "any"}]
                    },
                },
                {
                    "id": "out",
                    "type": "build-run",
                    "position": {"x": 300, "y": 0},
                    "config": {"command": "true"},
                },
            ],
            "edges": [
                {
                    "id": "e-item",
                    "source": "fan",
                    "target": "app",
                    "sourceHandle": "item",
                    "targetHandle": "first",
                    "condition": "success",
                },
                {
                    "id": "e-option",
                    "source": "v",
                    "target": "out",
                    "sourceHandle": "option-a",
                    "targetHandle": "args",
                    "condition": "success",
                },
                {
                    "id": "e-success",
                    "source": "v",
                    "target": "out",
                    "sourceHandle": "success",
                    "targetHandle": "args",
                    "condition": "success",
                },
            ],
            "metadata": {"entryPoints": ["fan", "v"]},
            "createdAt": 0,
            "updatedAt": 0,
        }
    )

    result = GraphValidator.validate(graph)
    assert result["valid"] is True, result["errors"]

    dumped = graph.model_dump()
    assert dumped["nodes"][1]["fanoutGroup"] == "g1"
    assert dumped["nodes"][2]["dynamicPorts"]["outputs"][0]["id"] == "option-a"


def test_condition_variants_and_new_port_types() -> None:
    # Derived success/failure variants resolve to the base port.
    assert check_handle_compatibility(
        "reasoner", "reasoner", "reasoning_success", "context"
    )[0]
    # error payloads are readable as strings.
    assert check_handle_compatibility(
        "reasoner", "reasoner", "reasoning_failure", "context"
    )[0]
    # array-fanout item is permissive at the static level (exact itemType is
    # enforced by the editor/executor).
    assert check_handle_compatibility(
        "array-fanout", "text-append", "item", "first"
    )[0]
    # verification option handles come from the instance-level dynamic port set.
    assert check_handle_compatibility(
        "verification",
        "build-run",
        "option-a",
        "args",
        {"outputs": [{"id": "option-a", "type": "any"}]},
    )[0]
    # an unknown handle is still rejected.
    assert not check_handle_compatibility(
        "verification", "build-run", "not-a-handle", "args"
    )[0]
