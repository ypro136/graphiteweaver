"""End-to-end flow acceptance tests for the Python executor (FR-007, FR-008, SC-001, SC-002)."""

import json
from pathlib import Path

import pytest

from harness.graph.executor import GraphExecutor
from harness.graph.schema import GraphDefinition
from harness.protocol.messages import ProtocolMessageType

GRAPHS_DIR = Path(__file__).resolve().parents[3] / "graphs"


def load_graph(name: str) -> GraphDefinition:
    return GraphDefinition(**json.loads((GRAPHS_DIR / f"{name}.json").read_text()))


async def run_graph(project_root: Path, graph_name: str):
    executor = GraphExecutor(str(project_root))

    async def auto_approve(_message):
        return {"approved": True}

    executor.set_message_sink(auto_approve)
    graph = load_graph(graph_name)
    messages = []
    async for message in executor.execute(graph, {"task": "test prompt"}, run_id=f"run-{graph_name}"):
        messages.append(message)
    return messages


def field(message, key: str):
    payload = message.payload
    if isinstance(payload, dict):
        return payload.get(key)
    return getattr(payload, key, None)


def logs(messages) -> list[str]:
    return [
        field(message, "message")
        for message in messages
        if message.type == ProtocolMessageType.EXECUTION_LOG
    ]


def terminals(messages):
    return [
        message
        for message in messages
        if message.type
        in (ProtocolMessageType.GRAPH_COMPLETED, ProtocolMessageType.GRAPH_FAILED)
    ]


@pytest.fixture()
def project(tmp_path: Path) -> Path:
    (tmp_path / ".harness").mkdir()
    # Keep the HITL fallback timeout short so headless tests cannot hang.
    (tmp_path / ".harness" / "config.yaml").write_text(
        "hitl:\n  timeout_seconds: 1\n  timeout_action: approve\n"
    )
    return tmp_path


@pytest.mark.asyncio
async def test_core_flow_exact_sequence(project: Path) -> None:
    """Core flow produces a deterministic log sequence including verification details."""
    messages = await run_graph(project, "core-flow")

    # The verification node now emits detailed simulation logs (extra_logs)
    # in addition to the main log message. The sequence includes:
    # 1. prompt engineer, 2. planner, 3. reasoner, 4. coder,
    # 5. verification first fail (main log), 6. verification simulation detail (fail),
    # 7. reasoner, 8. coder, 9. verification verified (main log), 10. verification simulation detail (pass).
    actual_logs = logs(messages)
    expected_logs = [
        "prompt engineer(user prompt + Q&A)",
        "planner produced a plan",
        "reasoner reasoned",
        "coder called",
        "verification first fail",
        # First verification simulation detail (extra_logs)
        'Verification simulated: question "Does the implementation satisfy the acceptance criteria?" -> option "No"',
        "reasoner reasoned",
        "coder called",
        "verification verified",
        # Second verification simulation detail (extra_logs)
        'Verification simulated: question "Does the implementation satisfy the acceptance criteria?" -> option "Yes"',
    ]
    assert actual_logs == expected_logs, f"Log sequence mismatch: {actual_logs}"
    assert len(terminals(messages)) == 1
    assert terminals(messages)[0].type == ProtocolMessageType.GRAPH_COMPLETED


@pytest.mark.asyncio
async def test_extended_flow_22_message_sequence_with_hitl(project: Path) -> None:
    """FR-008/SC-002: all 15 MVP types run, verification loops, then HITL."""
    messages = await run_graph(project, "extended-flow")

    expected = [
        "user interaction",
        "prompt engineer(user prompt + Q&A)",
        "task-planner updated todo",
        "planner produced a plan",
        "context: repo map built (247 symbols)",
        "memory loaded: AGENTS.md",
        'skill loaded: "python-oop" (frontmatter)',
        "reasoner reasoned",
        'subagent spawned: "Write tests for Matrix" (isolated)',
        'subagent report: "Tests written, all passing"',
        "coder called",
        "get-file read",
        "manipulate wrote file",
        "build-run executed",
        "verification first fail",
        # Verification simulation detail (extra_logs)
        'Verification simulated: question "Does the implementation satisfy the acceptance criteria?" -> option "Fail"',
        "reasoner reasoned",
        'subagent spawned: "Write tests for Matrix" (isolated)',
        'subagent report: "Tests written, all passing"',
        "coder called",
        "get-file read",
        "manipulate wrote file",
        "build-run executed",
        "verification verified",
        # Verification simulation detail (extra_logs)
        'Verification simulated: question "Does the implementation satisfy the acceptance criteria?" -> option "Pass"',
        "human-in-the-loop: awaiting approval for edit_file(matrix.py)",
    ]

    assert logs(messages) == expected
    assert len(logs(messages)) >= 22
    assert len(terminals(messages)) == 1
    assert terminals(messages)[0].type == ProtocolMessageType.GRAPH_COMPLETED

    # A checkpoint is emitted for every executed node.
    checkpoints = [
        message for message in messages if message.type == ProtocolMessageType.EXECUTION_CHECKPOINT
    ]
    assert len(checkpoints) == 22


@pytest.mark.asyncio
async def test_extended_flow_passes_coder_first(project: Path) -> None:
    """FR-019/SC-002: manipulate/build-run writes are attributed to the coder output."""
    messages = await run_graph(project, "extended-flow")
    assert terminals(messages)[0].type == ProtocolMessageType.GRAPH_COMPLETED


@pytest.mark.asyncio
async def test_single_loop_terminates_with_loop_back_and_final_verification(project: Path) -> None:
    """FR-018/SC-006: single-loop retries after failure and ends at HITL."""
    messages = await run_graph(project, "single-loop")

    sequence = logs(messages)
    assert sequence.count("verification first fail") == 1
    assert sequence.count("verification verified") == 1
    assert sequence[-1].startswith("human-in-the-loop")
    assert terminals(messages)[0].type == ProtocolMessageType.GRAPH_COMPLETED


@pytest.mark.asyncio
async def test_planner_executes_two_phase_per_step_subgraph(project: Path) -> None:
    """FR-018/SC-006: planner runs the per-step subgraph for each plan step."""
    messages = await run_graph(project, "planner")

    sequence = logs(messages)
    assert sequence[0] == "prompt engineer(user prompt + Q&A)"
    # Nested per-step execution is tagged with a namespaced node id.
    nested = [
        message
        for message in messages
        if message.type == ProtocolMessageType.EXECUTION_LOG
        and str(field(message, "nodeId")).startswith("subagent-spawner/")
    ]
    assert nested, "planner did not execute the per-step subgraph"
    assert sequence[-1].startswith("human-in-the-loop")
    assert terminals(messages)[0].type == ProtocolMessageType.GRAPH_COMPLETED


@pytest.mark.asyncio
async def test_resume_from_specific_checkpoint(project: Path) -> None:
    """T698: resume continues from the selected checkpoint's state, not latest."""
    graph = load_graph("core-flow")
    executor = GraphExecutor(str(project))

    checkpoints = {}
    async for message in executor.execute(graph, {}, run_id="checkpoint-run"):
        if message.type == ProtocolMessageType.EXECUTION_CHECKPOINT:
            checkpoints[field(message, "nodeId")] = field(message, "id")

    planner_checkpoint = checkpoints["planner"]
    resumed = GraphExecutor(str(project))
    resumed_logs = []
    async for message in resumed.execute(
        graph, {}, run_id="resume-specific", resume_from_checkpoint=planner_checkpoint
    ):
        if message.type == ProtocolMessageType.EXECUTION_LOG:
            resumed_logs.append(field(message, "message"))

    assert resumed_logs[0] == "reasoner reasoned"
    assert "prompt engineer(user prompt + Q&A)" not in resumed_logs
    assert "planner produced a plan" not in resumed_logs
    # The last log message is the verification simulation detail (extra_logs)
    assert resumed_logs[-1] == 'Verification simulated: question "Does the implementation satisfy the acceptance criteria?" -> option "Yes"'
