"""LangGraph StateGraph builder for Harness backend with conditional edge routing and checkpointing."""

import asyncio
import contextlib
import fnmatch
import json
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any, cast

from langchain_core.runnables import RunnableConfig
from langgraph.checkpoint.serde.jsonplus import JsonPlusSerializer
from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver
from langgraph.graph import END, START, StateGraph
from langgraph.pregel import Pregel

from ..nodes.base import BaseNode, SimulationResult
from ..nodes.registry import get_node_class
from ..protocol.messages import (
    CheckpointInfo,
    ExecutionLogEntry,
    GraphCompletedPayload,
    GraphFailedPayload,
    GraphStartedPayload,
    NodeCompletedPayload,
    NodeStartedPayload,
    NodeWaitingApprovalPayload,
    ProtocolError,
    ProtocolMessage,
    ProtocolMessageType,
    create_error_message,
    create_message,
)
from ..skills import expand_skills_for_prompt
from ..utils.logging import bind_context, clear_context, configure_logging, get_logger
from ..utils.secrets import scrub_secrets
from .call_coder import CallCoderSizingError, CallCoderTracker
from .checkpoint import CheckpointManager
from .coder_first import CoderFirstEnforcer, FileOperation
from .fanout import FanoutExpander
from .history import HistoryFolder
from .loop_breakers import LoopBreakerConfig, LoopBreakerError, LoopBreakers
from .schema import GraphDefinition, GraphEdge, GraphNode
from .state import ExecutionState
from .subgraph import SubgraphRunner
from ..hitl_manager import HitlManager, create_hitl_manager_from_config, FallbackAction


@dataclass
class ExecutionControl:
    """Mutable control state for a single graph run."""

    paused: bool = False
    stopped: bool = False
    step_mode: bool = False
    step_credits: int = 0
    event: asyncio.Event = field(default_factory=asyncio.Event)


class GraphExecutor:
    """Executes graphs using LangGraph with conditional edges and checkpointing."""

    def __init__(self, project_root: str):
        self.project_root = project_root
        self.checkpoint_manager = CheckpointManager(project_root)
        # LangGraph's SqliteSaver.from_conn_string expects a plain file path.
        self._conn_string = str(Path(project_root) / ".harness" / "checkpoints.db")
        self._controls: dict[str, ExecutionControl] = {}
        # Pending HITL approvals: run_id -> node_id -> Future[decision].
        self._approval_futures: dict[str, dict[str, asyncio.Future[Any]]] = {}
        # CODER-FIRST enforcement per Constitution V, FR-019.
        self._coder_first_enforcer = CoderFirstEnforcer()
        # Permission rules are loaded from the effective configuration so the
        # backend enforces the same declarative gates as the TypeScript engine.
        self._permission_rules: list[dict[str, Any]] = []
        self._subagent_restriction = True
        self._max_steps_per_task = 60
        self._max_wallclock_seconds = 3600
        self._max_parallel_nodes = 4
        self._max_tokens_per_prompt = 32768
        self._max_tokens_per_task = 300000
        self._max_usd_per_task = 1.0
        self._prompt_tokens = 0
        self._task_tokens = 0
        self._task_usd = 0.0
        self._loop_breakers = LoopBreakers()
        self._parallel_semaphore = asyncio.Semaphore(4)
        self._subgraph_runner = SubgraphRunner(project_root, 60)
        self._history_folder = HistoryFolder()
        self._call_coder_tracker = CallCoderTracker()
        # Runtime status overrides (e.g. a denied HITL node) consulted by the
        # conditional-edge routers. Keyed by (run_id, node_id).
        self._status_overrides: dict[tuple[str, str], str] = {}
        # Nodes whose node:started was emitted from inside the wrapper.
        self._started_nodes: set[tuple[str, str]] = set()
        # Optional sink used to emit messages while a node is executing
        # (notably node:waiting_approval from inside the HITL wrapper).
        self.message_sink: Callable[[ProtocolMessage], Awaitable[dict[str, Any] | None]] | None = None

        # HITL Manager (FR-009, FR-016, FR-011)
        self._hitl_manager: HitlManager | None = None
        self._hitl_timeout_ms = 300000
        self._hitl_timeout_action = "deny"
        self._hitl_allow_modify = True
        try:
            from ..config.loader import load_config

            config = load_config(project_root=self.project_root)
            # FR-021: declaration-order first-match-wins.
            self._permission_rules = [
                rule.model_dump() for rule in config.permissions.rules
            ]
            self._subagent_restriction = bool(config.permissions.subagent_restriction)
            self._max_steps_per_task = int(config.budgets.max_steps_per_task)
            self._max_wallclock_seconds = int(config.budgets.max_wallclock_seconds)
            self._max_tokens_per_prompt = int(config.budgets.max_tokens_per_prompt)
            self._max_tokens_per_task = int(config.budgets.max_tokens_per_task)
            self._max_usd_per_task = float(config.budgets.max_usd_per_task)
            self._max_parallel_nodes = max(1, int(config.execution.max_parallel_nodes))
            self._loop_breakers = LoopBreakers(
                LoopBreakerConfig(
                    max_retries=int(config.loopBreakers.max_retries),
                    max_same_tool_without_verify=int(
                        config.loopBreakers.max_same_tool_without_verify
                    ),
                    max_success_without_verify=int(
                        config.loopBreakers.max_success_without_verify
                    ),
                    require_read_before_edit=bool(
                        config.loopBreakers.require_read_before_edit
                    ),
                    anti_read_enabled=bool(config.loopBreakers.anti_read_enabled),
                )
            )
            self._hitl_timeout_ms = max(1, int(config.hitl.timeout_seconds)) * 1000
            self._hitl_timeout_action = str(config.hitl.timeout_action)
            self._hitl_allow_modify = bool(config.hitl.allow_modify)
            # Initialize HITL manager with config
            self._hitl_manager = create_hitl_manager_from_config(
                {
                    "timeout_seconds": config.hitl.timeout_seconds,
                    "timeout_action": config.hitl.timeout_action,
                    "allow_modify": config.hitl.allow_modify,
                },
                message_sink=self.message_sink,
            )
            self._subgraph_runner = SubgraphRunner(
                self.project_root, self._max_steps_per_task
            )
            self._history_folder = HistoryFolder(
                keep_recent=int(config.history.keep_recent),
                condense_every=int(config.history.condense_every),
            )
        except Exception:
            # Configuration is optional for execution; default to no rules.
            self._permission_rules = []

    def set_message_sink(
        self,
        sink: Callable[[ProtocolMessage], Awaitable[dict[str, Any] | None]] | None,
    ) -> None:
        """Set a callback that emits protocol messages during node execution."""
        self.message_sink = sink
        if self._hitl_manager is not None:
            self._hitl_manager.set_message_sink(sink)

    # ------------------------------------------------------------------
    # Execution control (pause / resume / stop / step)
    # ------------------------------------------------------------------
    def _control(self, run_id: str) -> ExecutionControl:
        """Return (creating if needed) the control state for a run."""
        control = self._controls.get(run_id)
        if control is None:
            control = ExecutionControl()
            self._controls[run_id] = control
        return control

    def pause(self, run_id: str) -> None:
        """Pause a run after the current node event."""
        self._control(run_id).paused = True

    def resume(self, run_id: str) -> None:
        """Resume a paused run."""
        control = self._control(run_id)
        control.paused = False
        control.step_mode = False
        control.event.set()

    def stop(self, run_id: str) -> None:
        """Stop a run, waking it if it is paused."""
        control = self._control(run_id)
        control.stopped = True
        control.paused = False
        control.event.set()

    def step(self, run_id: str) -> None:
        """Grant a single node execution and wake a paused run."""
        control = self._control(run_id)
        control.step_mode = True
        control.step_credits += 1
        control.paused = False
        control.event.set()

    def is_paused(self, run_id: str) -> bool:
        return self._control(run_id).paused

    def is_stopped(self, run_id: str) -> bool:
        return self._control(run_id).stopped

    @property
    def max_retries(self) -> int:
        """Configured retry limit (FR-020, loopBreakers.maxRetries)."""
        return self._loop_breakers.config.max_retries

    # ------------------------------------------------------------------
    # Permission enforcement (FR-021)
    # ------------------------------------------------------------------
    def record_usage(
        self, prompt_tokens: int = 0, completion_tokens: int = 0, usd: float = 0.0
    ) -> None:
        """Record token/USD usage for budget enforcement (FR-023, FR-024)."""
        self._prompt_tokens += max(0, prompt_tokens)
        self._task_tokens += max(0, prompt_tokens) + max(0, completion_tokens)
        self._task_usd += max(0.0, usd)

    def _budget_violation(self) -> str | None:
        if self._prompt_tokens > self._max_tokens_per_prompt:
            return (
                f"Prompt token budget exceeded "
                f"({self._prompt_tokens}/{self._max_tokens_per_prompt})"
            )
        if self._task_tokens > self._max_tokens_per_task:
            return (
                f"Task token budget exceeded "
                f"({self._task_tokens}/{self._max_tokens_per_task})"
            )
        if self._task_usd > self._max_usd_per_task:
            return (
                f"USD budget exceeded ({self._task_usd:.4f}/{self._max_usd_per_task:.2f})"
            )
        return None

    def _check_permission(
        self,
        action: str,
        path: str,
        is_subagent: bool = False,
    ) -> tuple[bool, str | None]:
        """Evaluate permission rules first-match-wins.

        Returns ``(allowed, reason)``. An empty rule set allows the operation
        so that a project without explicit configuration still runs.
        """
        if not self._permission_rules:
            return True, None

        def rule_allows(rule: dict[str, Any]) -> bool:
            allow = rule.get("allow")
            if allow is not None:
                return bool(allow)
            return rule.get("effect") == "allow"

        if is_subagent and self._subagent_restriction:
            explicit = next(
                (
                    rule
                    for rule in self._permission_rules
                    if rule.get("action") == action
                    and fnmatch.fnmatch(path, rule.get("path", "**"))
                    and rule_allows(rule)
                    and rule.get("subagent_allowed") is True
                ),
                None,
            )
            if explicit is None:
                return False, "Subagent not explicitly allowed for this action"

        # First-match-wins in declaration order (FR-021).
        for rule in self._permission_rules:
            if rule.get("action") != action:
                continue
            if not fnmatch.fnmatch(path, rule.get("path", "**")):
                continue
            if not rule_allows(rule):
                return False, f"Explicitly denied by rule: {rule.get('path')}"
            if is_subagent and rule.get("subagent_allowed") is False:
                return False, "Subagent explicitly denied for this action"
            return True, None

        return False, "No matching permission rule (default deny)"

    # ------------------------------------------------------------------
    # Async HITL approval coordination (FR-011) - delegated to HitlManager
    # ------------------------------------------------------------------
    def request_approval(self, run_id: str, node_id: str) -> asyncio.Future[Any]:
        """Create (or reuse) a future that resolves when the node is approved.

        Delegates to HitlManager. This method is kept for backward compatibility
        with the protocol handler.
        """
        if self._hitl_manager is None:
            # Fallback to legacy behavior if manager not initialized
            run_futures = self._approval_futures.setdefault(run_id, {})
            future = run_futures.get(node_id)
            if future is None or future.done():
                future = asyncio.get_running_loop().create_future()
                run_futures[node_id] = future
            return future

        # Use a minimal request - the actual request with details happens in the node wrapper
        return self._hitl_manager.request_approval(
            run_id=run_id,
            node_id=node_id,
            operation="awaiting approval",
            details={},
        )

    def resolve_approval(self, run_id: str, node_id: str, decision: dict[str, Any]) -> bool:
        """Deliver an approval decision to a waiting node.

        Delegates to HitlManager. This method is kept for backward compatibility
        with the protocol handler.
        """
        if self._hitl_manager is None:
            # Fallback to legacy behavior
            future = self._approval_futures.get(run_id, {}).get(node_id)
            if future is None or future.done():
                return False
            future.set_result(decision)
            return True

        return self._hitl_manager.resolve_approval(run_id, node_id, decision)

    async def _wait_for_approval(
        self,
        run_id: str,
        node_id: str,
        timeout_ms: int,
        fallback: dict[str, Any],
    ) -> dict[str, Any]:
        """Wait for a protocol approval, falling back to the simulated decision.

        Delegates to HitlManager. For backward compatibility with internal tests,
        creates a request if one doesn't exist.
        """
        if self._hitl_manager is None:
            # Fallback to legacy behavior
            future = self.request_approval(run_id, node_id)
            try:
                return await asyncio.wait_for(future, timeout=max(timeout_ms, 1) / 1000.0)
            except TimeoutError:
                return fallback
            finally:
                self._approval_futures.get(run_id, {}).pop(node_id, None)

        # Ensure a request exists in HitlManager (for backward compat with tests)
        run_approvals = self._hitl_manager._pending_approvals.get(run_id, {})
        if node_id not in run_approvals or run_approvals[node_id].future.done():
            self._hitl_manager.request_approval(
                run_id=run_id,
                node_id=node_id,
                operation="awaiting approval",
                details={},
                timeout_ms=timeout_ms,
                timeout_action=self._hitl_timeout_action,
                approval_fallback=None,
            )

        return await self._hitl_manager.wait_for_approval(
            run_id=run_id,
            node_id=node_id,
            timeout_ms=timeout_ms,
            fallback=fallback,
        )

    async def _apply_control(
        self, run_id: str, graph: GraphDefinition
    ) -> AsyncIterator[ProtocolMessage]:
        """Yield control messages and block until execution may continue."""
        control = self._control(run_id)
        while True:
            if control.stopped:
                yield create_message(
                    ProtocolMessageType.GRAPH_FAILED,
                    GraphFailedPayload(
                        runId=run_id,
                        graphId=graph.id,
                        error=ProtocolError(
                            code="GRAPH_STOPPED",
                            message="Graph execution stopped by user",
                            recoverable=True,
                        ),
                        failedNodeId="",
                        executionLog=[],
                        durationMs=0,
                    ),
                )
                return

            if control.step_mode:
                if control.step_credits > 0:
                    control.step_credits -= 1
                    return
                control.paused = True

            if not control.paused:
                return

            # Clear before yielding so a resume/step that arrives while the
            # consumer is handling the paused message is not lost.
            control.event.clear()
            if not control.paused or control.stopped:
                continue

            yield create_message(
                ProtocolMessageType.GRAPH_PAUSED, {"runId": run_id}
            )
            await control.event.wait()

    async def execute(
        self,
        graph: GraphDefinition,
        initial_variables: dict[str, Any],
        run_id: str,
        resume_from_checkpoint: str | None = None,
    ) -> AsyncIterator[ProtocolMessage]:
        """Execute a graph and yield protocol messages for each step."""

        # Structured logging with correlation IDs (Constitution: Observability).
        configure_logging()
        bind_context(run_id=run_id, graph_id=graph.id)
        logger = get_logger("harness.executor")
        logger.info("execution.started")

        # Reset CODER-FIRST enforcer for new execution (Constitution V)
        self._coder_first_enforcer.reset()

        # Reset deterministic loop breakers and bound fan-out concurrency
        # (FR-003, FR-020, FR-023/024).
        self._history_folder.reset()
        self._call_coder_tracker.reset()
        self._prompt_tokens = 0
        self._task_tokens = 0
        self._task_usd = 0.0
        self._loop_breakers.reset()
        self._loop_breakers.graph_has_verification = any(
            node.type == "verification" for node in graph.nodes
        )
        
        # Configure loop breakers with graph's retry policy and loop breaker config (FR-006)
        global_config = graph.metadata.globalConfig if graph.metadata else {}
        if global_config:
            # Retry policy
            retry_policy = global_config.get("defaultRetryPolicy")
            if retry_policy:
                self._loop_breakers.config.max_retries = retry_policy.get("maxAttempts", 3) - 1
                self._loop_breakers.config.harness_loop_max_retries = retry_policy.get("maxAttempts", 10)
            
            # Loop breaker config
            loop_breaker_config = global_config.get("loopBreakers")
            if loop_breaker_config:
                self._loop_breakers.config.max_loop_iterations = loop_breaker_config.get("maxIterations", 10)
                self._loop_breakers.config.soft_limit = loop_breaker_config.get("softLimit", 3)
                self._loop_breakers.config.progress_threshold = loop_breaker_config.get("progressThreshold", 0.1)
                self._loop_breakers.config.progress_metric = loop_breaker_config.get("progressMetric", "outputChange")
        
        self._parallel_semaphore = asyncio.Semaphore(self._max_parallel_nodes)
        for override_key in [
            candidate for candidate in self._status_overrides if candidate[0] == run_id
        ]:
            self._status_overrides.pop(override_key, None)
        self._started_nodes = {
            entry for entry in self._started_nodes if entry[0] != run_id
        }

        # Expand auto-invoke/@skill mentions at graph-build time
        # (Constitution X, FR-015).
        expanded_skills = await expand_skills_for_prompt(
            str(initial_variables.get("task", "")), self.project_root
        )
        if expanded_skills:
            initial_variables = {
                **initial_variables,
                "_skill_context": [
                    skill.get("content") or skill.get("frontmatter", {})
                    for skill in expanded_skills
                ],
            }

        # Scrub everything (including expanded skill content) before it enters
        # state or checkpoints (Constitution: Security, T703).
        initial_variables = scrub_secrets(initial_variables)

        # Resolve the resume entry from the selected checkpoint's state before
        # building the workflow (T698).
        resume_state: dict[str, Any] | None = None
        resume_entry: str | None = None
        if resume_from_checkpoint:
            loaded = await self.checkpoint_manager.load_with_thread(resume_from_checkpoint)
            if loaded:
                resume_state = loaded[0]
                resume_entry = self._next_after_state(graph, resume_state)

        # Build the StateGraph with conditional edges
        workflow = self._build_workflow(graph, resume_entry)

        # Compile with checkpointing using the async context manager
        async with AsyncSqliteSaver.from_conn_string(self._conn_string) as checkpointer:
            # Allow the graph schema enums stored in state (LangGraph blocks
            # unregistered msgpack types in future versions).
            checkpointer.serde = JsonPlusSerializer(
                allowed_msgpack_modules=[
                    ("harness.graph.schema", name)
                    for name in ("NodeType", "NodeStatus", "EdgeCondition", "GraphNode", "GraphEdge")
                ]
            )
            app: Pregel[ExecutionState, ExecutionState, ExecutionState] = cast(
                Pregel[ExecutionState, ExecutionState, ExecutionState], 
                workflow.compile(checkpointer=checkpointer)
            )

            # Initial state
            initial_state: ExecutionState = {
                "run_id": run_id,
                "graph_id": graph.id,
                "project_root": self.project_root,
                "current_node_id": None,
                "completed_nodes": [],
                "failed_nodes": [],
                "variables": initial_variables,
                "node_outputs": {},
                "node_results": {},
                "file_operations": [],
                "symbol_index": None,
                "repo_map": None,
                "memory": None,
                "loaded_skills": scrub_secrets(expanded_skills),
                "subagents": [],
                "checkpoints": [],
                "status": "running",
                "error": None,
                "approval_pending": None,
                "node_statuses": {},
            }

            config: RunnableConfig = {
                "configurable": {"thread_id": run_id},
                "metadata": {"graph_id": graph.id, "run_id": run_id},
            }

            # Get entry nodes
            entry_points = graph.metadata.entryPoints if graph.metadata else []
            if not entry_points:
                fanout_group_ids = self._fanout_group_ids(graph)
                entry_points = [
                    n.id
                    for n in graph.nodes
                    if n.id not in fanout_group_ids
                    and not n.dependsOn
                    and not any(e.target == n.id for e in graph.edges)
                ]

            if resume_state is not None:
                state_keys = set(ExecutionState.__annotations__)
                initial_state_map = cast(dict[str, Any], initial_state)
                for key, value in resume_state.items():
                    if key in state_keys:
                        initial_state_map[key] = value
                initial_state["run_id"] = run_id
                initial_state["graph_id"] = graph.id
                initial_state["project_root"] = self.project_root
                if resume_entry is None:
                    # The checkpoint is at the end of the run.
                    yield create_message(
                        ProtocolMessageType.GRAPH_STARTED,
                        GraphStartedPayload(
                            runId=run_id, graphId=graph.id, entryNodes=[]
                        ),
                    )
                    final_variables = dict(initial_state.get("variables") or {})
                    yield create_message(
                        ProtocolMessageType.GRAPH_COMPLETED,
                        GraphCompletedPayload(
                            runId=run_id,
                            graphId=graph.id,
                            finalVariables=final_variables,
                            executionLog=[],
                            durationMs=0,
                            finalCheckpointId=resume_from_checkpoint,
                        ),
                    )
                    return
                entry_points = [resume_entry]

            # Send graph:started
            yield create_message(ProtocolMessageType.GRAPH_STARTED, GraphStartedPayload(
                runId=run_id,
                graphId=graph.id,
                entryNodes=entry_points,
            ))

            # Execute with streaming
            execution_log: list[ExecutionLogEntry] = []
            last_checkpoint_id = None
            step_count = 0
            run_started = asyncio.get_event_loop().time()

            try:
                # Resume from the merged state; the workflow entry override
                # starts execution after the checkpointed node.
                stream_input = initial_state
                # Stream events from LangGraph. Passing None resumes from the
                # checkpointed state; otherwise start from the initial state.
                stream_input = initial_state
                pending_checkpoint: dict[str, Any] | None = None
                async for event in app.astream(stream_input, config=config):
                    # Honour pause/stop/step control before processing this event.
                    async for control_message in self._apply_control(run_id, graph):
                        yield control_message
                    if self._control(run_id).stopped:
                        return

                    if pending_checkpoint is not None:
                        thread_id = str(config["configurable"].get("thread_id", run_id))
                        step = pending_checkpoint.get("step")
                        checkpoint_id = None
                        if isinstance(step, int):
                            checkpoint_id = await self.checkpoint_manager.find_checkpoint_by_step(
                                thread_id, step + 1
                            )
                        if checkpoint_id is None:
                            checkpoint_id = await self.checkpoint_manager.latest_checkpoint_id(
                                thread_id
                            )
                        if checkpoint_id:
                            await self.checkpoint_manager.annotate(
                                checkpoint_id,
                                str(pending_checkpoint["node_id"]),
                                graph.id,
                            )
                            last_checkpoint_id = checkpoint_id
                            yield create_message(
                                ProtocolMessageType.EXECUTION_CHECKPOINT,
                                CheckpointInfo(
                                    id=checkpoint_id,
                                    graphId=graph.id,
                                    runId=run_id,
                                    nodeId=str(pending_checkpoint["node_id"]),
                                    createdAt=int(datetime.now().timestamp() * 1000),
                                    sizeBytes=int(pending_checkpoint.get("size", 0)),
                                ),
                            )
                        pending_checkpoint = None

                    # Process each node event
                    for node_id, node_state in event.items():
                        if node_id == "__start__":
                            continue

                        # Enforce the per-task step and wall-clock budgets before
                        # dispatching another node (FR-023 / FR-024).
                        step_count += 1
                        elapsed = asyncio.get_event_loop().time() - run_started
                        budget_reason = self._budget_violation()
                        if (
                            step_count > self._max_steps_per_task
                            or elapsed > self._max_wallclock_seconds
                            or budget_reason
                        ):
                            reason = (
                                f"Step budget exceeded ({self._max_steps_per_task})"
                                if step_count > self._max_steps_per_task
                                else f"Wall-clock budget exceeded ({self._max_wallclock_seconds}s)"
                                if elapsed > self._max_wallclock_seconds
                                else str(budget_reason)
                            )
                            yield create_message(
                                ProtocolMessageType.GRAPH_FAILED,
                                {
                                    "runId": run_id,
                                    "graphId": graph.id,
                                    "error": {"code": "BUDGET_EXCEEDED", "message": reason},
                                    "executionLog": execution_log,
                                },
                            )
                            return

                        # Node events carry only the channels the node changed.
                        # `aget_state` during a stream may still expose the
                        # pre-super-step snapshot, so merge the event delta over
                        # it before reading results/approvals.
                        try:
                            snapshot = await app.aget_state(config)
                            current_state = dict(snapshot.values) if snapshot.values else {}
                        except Exception:
                            current_state = {}
                        delta = node_state if isinstance(node_state, dict) else {}
                        if delta:
                            merged_variables = {
                                **(current_state.get("variables") or {}),
                                **(delta.get("variables") or {}),
                            }
                            current_state["variables"] = merged_variables
                            current_state["completed_nodes"] = list(
                                dict.fromkeys(
                                    [
                                        *(current_state.get("completed_nodes") or []),
                                        *(delta.get("completed_nodes") or []),
                                    ]
                                )
                            )
                            current_state["failed_nodes"] = list(
                                dict.fromkeys(
                                    [
                                        *(current_state.get("failed_nodes") or []),
                                        *(delta.get("failed_nodes") or []),
                                    ]
                                )
                            )
                            for channel in ("node_results", "node_outputs", "node_statuses"):
                                if delta.get(channel):
                                    current_state[channel] = {
                                        **(current_state.get(channel) or {}),
                                        **delta[channel],
                                    }
                            if "approval_pending" in delta:
                                current_state["approval_pending"] = delta["approval_pending"]
                        
                        # Send node:started unless the wrapper already emitted it
                        # (the daemon path emits before execution).
                        if (run_id, node_id) not in self._started_nodes:
                            started_payload = NodeStartedPayload(
                                runId=run_id,
                                nodeId=node_id,
                                nodeType=self._get_node_type(graph, node_id),
                                inputValues=scrub_secrets(
                                    current_state.get("variables", {})
                                ),
                                config=self._get_node_config(graph, node_id),
                            )
                            yield create_message(
                                ProtocolMessageType.NODE_STARTED, started_payload
                            )
                            self._started_nodes.add((run_id, node_id))

                        # Reuse the result produced by the node wrapper so the
                        # node is not executed twice (once for state, once for logs).
                        stored_result = current_state.get("node_results", {}).get(node_id)

                        # HITL decisions are resolved inside the node wrapper;
                        # the stored result already reflects approve/deny/modify.
                        if stored_result:
                            result = SimulationResult(
                                output_values=stored_result.get("output_values", {}),
                                log_message=stored_result.get("log_message", ""),
                                delay_ms=stored_result.get("delay_ms"),
                                extra_logs=list(stored_result.get("extra_logs") or []),
                            )
                        else:
                            result = await self._simulate_node(graph, node_id, current_state)

                        # Create log entry
                        log_entry = ExecutionLogEntry(
                            timestamp=int(datetime.now().timestamp() * 1000),
                            nodeId=node_id,
                            nodeType=self._get_node_type(graph, node_id),
                            message=str(scrub_secrets(result.log_message)),
                            level="info",
                            metadata={"output": scrub_secrets(result.output_values)},
                        )
                        execution_log.append(log_entry)
                        bind_context(node_id=node_id)
                        logger.info(
                            "node.completed" if result.output_values is not None else "node.run",
                            node_type=self._get_node_type(graph, node_id),
                            status=current_state.get("node_statuses", {}).get(
                                node_id, "completed"
                            ),
                        )
                        self._history_folder.add(
                            node_id,
                            self._get_node_type(graph, node_id),
                            result.log_message,
                        )

                        # Send execution:log
                        yield create_message(ProtocolMessageType.EXECUTION_LOG, log_entry)
                        for extra_message in result.extra_logs:
                            extra_entry = ExecutionLogEntry(
                                timestamp=int(datetime.now().timestamp() * 1000),
                                nodeId=node_id,
                                nodeType=self._get_node_type(graph, node_id),
                                message=str(scrub_secrets(extra_message)),
                                level="info",
                                metadata={"output": scrub_secrets(result.output_values)},
                            )
                            execution_log.append(extra_entry)
                            self._history_folder.add(
                                node_id,
                                self._get_node_type(graph, node_id),
                                extra_message,
                            )
                            yield create_message(
                                ProtocolMessageType.EXECUTION_LOG, extra_entry
                            )
                        yield create_message(
                            ProtocolMessageType.EXECUTION_VARIABLES,
                            {
                                "runId": run_id,
                                "variables": scrub_secrets(
                                    current_state.get("variables", {})
                                ),
                            },
                        )

                        # Emit the nested subgraph's log entries (FR-010). They
                        # use a namespaced node id so parent and child are
                        # distinguishable in the execution log.
                        nested_logs = result.output_values.get("subgraphLogs")
                        if isinstance(nested_logs, list):
                            for nested in nested_logs:
                                if not isinstance(nested, dict):
                                    continue
                                nested_entry = ExecutionLogEntry(
                                    timestamp=int(nested.get("timestamp", 0))
                                    or int(datetime.now().timestamp() * 1000),
                                    nodeId=str(nested.get("nodeId", node_id)),
                                    nodeType=str(nested.get("nodeType", "unknown")),
                                    message=str(scrub_secrets(nested.get("message", ""))),
                                    level=str(nested.get("level", "info")),
                                    metadata={"parentNodeId": node_id, "subgraph": True},
                                )
                                execution_log.append(nested_entry)
                                self._history_folder.add(
                                    str(nested.get("nodeId", node_id)),
                                    str(nested.get("nodeType", "unknown")),
                                    str(nested.get("message", "")),
                                )
                                yield create_message(
                                    ProtocolMessageType.EXECUTION_LOG, nested_entry
                                )

                        # Defer the checkpoint until the next event, when
                        # LangGraph has committed the post-node snapshot; the
                        # current snapshot is the pre-node checkpoint (T698).
                        snapshot_step = None
                        try:
                            snapshot_for_step = await app.aget_state(config)
                            metadata = snapshot_for_step.metadata or {}
                            snapshot_step = metadata.get("step")
                        except Exception:
                            snapshot_step = None
                        pending_checkpoint = {
                            "node_id": node_id,
                            "step": snapshot_step,
                            "size": len(json.dumps(current_state).encode()),
                        }
                        checkpoint_id = None

                        # Emit node:failed for failed nodes (verification
                        # failure, denied/timed-out HITL) so clients and
                        # conditional routing agree.
                        node_status = current_state.get("node_statuses", {}).get(
                            node_id, "completed"
                        )
                        if node_status == "failed":
                            decision = result.output_values.get("decision")
                            reason = (
                                str(decision.get("reason"))
                                if isinstance(decision, dict) and decision.get("reason")
                                else f"{self._get_node_type(graph, node_id)} failed"
                            )
                            yield create_message(
                                ProtocolMessageType.NODE_FAILED,
                                {
                                    "runId": run_id,
                                    "nodeId": node_id,
                                    "error": ProtocolError(
                                        code="NODE_FAILED",
                                        message=reason,
                                        recoverable=True,
                                    ),
                                    "retryable": False,
                                },
                            )
                        else:
                            completed_payload = NodeCompletedPayload(
                                runId=run_id,
                                nodeId=node_id,
                                outputValues=result.output_values,
                                executionLogEntry=log_entry,
                                durationMs=result.delay_ms or 0,
                                checkpointId=checkpoint_id,
                            )
                            yield create_message(
                                ProtocolMessageType.NODE_COMPLETED, completed_payload
                            )

                if pending_checkpoint is not None:
                    thread_id = str(config["configurable"].get("thread_id", run_id))
                    checkpoint_id = await self.checkpoint_manager.latest_checkpoint_id(thread_id)
                    if checkpoint_id:
                        await self.checkpoint_manager.annotate(
                            checkpoint_id,
                            str(pending_checkpoint["node_id"]),
                            graph.id,
                        )
                        last_checkpoint_id = checkpoint_id
                        yield create_message(
                            ProtocolMessageType.EXECUTION_CHECKPOINT,
                            CheckpointInfo(
                                id=checkpoint_id,
                                graphId=graph.id,
                                runId=run_id,
                                nodeId=str(pending_checkpoint["node_id"]),
                                createdAt=int(datetime.now().timestamp() * 1000),
                                sizeBytes=int(pending_checkpoint.get("size", 0)),
                            ),
                        )
                    pending_checkpoint = None

                # Persist the folded history into the final checkpoint state and
                # expose it in the completion variables (FR-022).
                if self._history_folder.entries:
                    with contextlib.suppress(Exception):
                        await app.aupdate_state(
                            config,
                            {"variables": {"_history": self._history_folder.export()}},
                        )

                # Graph completed successfully
                final_state = await app.aget_state(config)
                final_vars = final_state.values.get("variables", {}) if final_state.values else {}
                final_vars = {
                    **final_vars,
                    "_history": self._history_folder.export(),
                    "_historyStats": self._history_folder.get_stats(),
                    "_loadedSkills": (
                        final_state.values.get("loaded_skills", [])
                        if final_state.values
                        else expanded_skills
                    ),
                }

                # call_coder single-unit sizing at execution end (FR-019).
                call_coder_result = self._call_coder_tracker.validate()
                if not call_coder_result["compliant"]:
                    message = (
                        "call_coder sizing violations: "
                        + "; ".join(call_coder_result["violations"])
                    )
                    yield create_message(
                        ProtocolMessageType.GRAPH_FAILED,
                        GraphFailedPayload(
                            runId=run_id,
                            graphId=graph.id,
                            error=ProtocolError(
                                code="CALL_CODER_SIZING_VIOLATION",
                                message=message,
                                recoverable=False,
                            ),
                            failedNodeId="call-coder-policy",
                            executionLog=execution_log,
                            durationMs=0,
                            lastCheckpointId=last_checkpoint_id,
                        ),
                    )
                    return

                # CODER-FIRST validation at execution end (Constitution V MUST principle)
                coder_first_result = self._coder_first_enforcer.validate()
                if not coder_first_result["compliant"]:
                    message = f"CODER-FIRST compliance failed: {'; '.join(coder_first_result['violations'])}"
                    yield create_message(ProtocolMessageType.GRAPH_FAILED, GraphFailedPayload(
                        runId=run_id,
                        graphId=graph.id,
                        error=ProtocolError(code="CODER_FIRST_VIOLATION", message=message, recoverable=False),
                        failedNodeId="coder-first-policy",
                        executionLog=execution_log,
                        durationMs=0,
                        lastCheckpointId=last_checkpoint_id,
                    ))
                    return

                yield create_message(ProtocolMessageType.GRAPH_COMPLETED, GraphCompletedPayload(
                    runId=run_id,
                    graphId=graph.id,
                    finalVariables=final_vars,
                    executionLog=execution_log,
                    durationMs=0,  # Would calculate actual duration
                    finalCheckpointId=last_checkpoint_id,
                ))

            except CallCoderSizingError as e:
                yield create_message(
                    ProtocolMessageType.GRAPH_FAILED,
                    GraphFailedPayload(
                        runId=run_id,
                        graphId=graph.id,
                        error=ProtocolError(
                            code="CALL_CODER_SIZING_VIOLATION",
                            message=e.message,
                            recoverable=False,
                        ),
                        failedNodeId="call-coder-policy",
                        executionLog=execution_log,
                        durationMs=0,
                        lastCheckpointId=last_checkpoint_id,
                    ),
                )

            except LoopBreakerError as e:
                # Deterministic guard failure (FR-020, Constitution IV).
                yield create_message(ProtocolMessageType.GRAPH_FAILED, GraphFailedPayload(
                    runId=run_id,
                    graphId=graph.id,
                    error=ProtocolError(
                        code="LOOP_BREAKER_TRIGGERED",
                        message=f"{e.guard}: {e.message}",
                        recoverable=False,
                    ),
                    failedNodeId="loop-breaker",
                    executionLog=execution_log,
                    durationMs=0,
                    lastCheckpointId=last_checkpoint_id,
                ))

            except Exception as e:
                # Graph failed. Use the last persisted state to identify the
                # node that did not complete.
                try:
                    failed_state = await app.aget_state(config)
                    completed_nodes = failed_state.values.get("completed_nodes", [])
                except Exception:
                    completed_nodes = initial_state.get("completed_nodes", [])
                failed_node = next(
                    (node.id for node in graph.nodes if node.id not in completed_nodes),
                    None,
                )

                yield create_message(ProtocolMessageType.GRAPH_FAILED, GraphFailedPayload(
                    runId=run_id,
                    graphId=graph.id,
                    error=create_error_message("EXECUTION_FAILED", str(e)).error or ProtocolError(
                        code="EXECUTION_FAILED", message=str(e), recoverable=False
                    ),
                    failedNodeId=failed_node or "unknown",
                    executionLog=execution_log,
                    durationMs=0,
                    lastCheckpointId=last_checkpoint_id,
                ))

            finally:
                self._controls.pop(run_id, None)
                clear_context()

    def _build_workflow(
        self, graph: GraphDefinition, entry_override: str | None = None
    ) -> StateGraph[ExecutionState]:
        """Build LangGraph StateGraph from graph definition with conditional edges."""
        workflow: StateGraph[ExecutionState] = StateGraph(ExecutionState)

        # Tagged fan-out group members execute only as per-element copies
        # (FR-075), never as top-level nodes.
        fanout_group_ids = self._fanout_group_ids(graph)

        # Add nodes
        for node in graph.nodes:
            if node.id in fanout_group_ids:
                continue
            node_class = get_node_class(node.type)
            if node_class:
                async def node_wrapper(state: ExecutionState, node: GraphNode = node, node_class: Any = node_class) -> ExecutionState:
                    # Initialize forced call_coder tracking variables
                    forced_coder_result: SimulationResult | None = None
                    forced_coder_key: str | None = None
                    
                    if node.disabled:
                        # Disabled nodes are skipped but still satisfy success
                        # edges so downstream nodes can run (data-model GraphNode).
                        return {
                            "completed_nodes": [node.id],
                            "variables": {},
                            "node_statuses": {node.id: "skipped"},
                            "node_outputs": {node.id: {}},
                            "node_results": {
                                node.id: {
                                    "output_values": {},
                                    "log_message": f"{node.type}: skipped (disabled)",
                                    "delay_ms": 0,
                                }
                            },
                        }

                    # Enforce deterministic loop breakers before the node runs
                    # (FR-020, Constitution IV). A tripped guard aborts the run
                    # with a deterministic error instead of looping.
                    self._loop_breakers.validate_before_node(node.id, node.type)

                    # Enforce declarative permission gates before the node runs.
                    action_map = {
                        "file-getter": "read",
                        "manipulate": "write",
                        "build-run": "execute",
                        "human-in-the-loop": "write",
                        "user-interaction": "read",  # user-interaction may read files for prompts
                    }
                    action = action_map.get(node.type)
                    if action:
                        # Determine path from node config or input values
                        path = "."
                        # Check node.config first (static config), then inputValues (dynamic)
                        if node.config:
                            path = str(node.config.get("path") or node.config.get("file") or ".")
                        if node.inputValues:
                            path = str(node.inputValues.get("path") or node.inputValues.get("file") or path)
                        allowed, reason = self._check_permission(action, path)
                        if not allowed:
                            raise PermissionError(reason or "Permission denied")

                    instance = node_class(node)
                    # Expose the graph to nodes that expand tagged groups.
                    instance.graph = graph
                    inputs = self._gather_inputs(state, node, graph)

                    # Emit node:started before the node runs so clients see
                    # "running" in real time (FR-005, FR-006).
                    wrapper_run_id = str(state.get("run_id", ""))
                    if self.message_sink is not None:
                        await self.message_sink(
                            create_message(
                                ProtocolMessageType.NODE_STARTED,
                                NodeStartedPayload(
                                    runId=wrapper_run_id,
                                    nodeId=node.id,
                                    nodeType=node.type,
                                    inputValues=scrub_secrets(inputs),
                                    config=node.config or {},
                                ),
                            )
                        )
                        self._started_nodes.add((wrapper_run_id, node.id))

                    if node.type == "coder":
                        self._call_coder_tracker.start_call(
                            f"call-{node.id}-{int(datetime.now().timestamp() * 1000)}"
                        )
                    # Bound implicit fan-out concurrency (FR-003) and enforce
                    # the node's optional timeoutMs (edge case: node timeout).
                    node_timeout_ms = (node.config or {}).get("timeoutMs")
                    timed_out = False
                    async with self._parallel_semaphore:
                        if node_timeout_ms is not None and node.type != "human-in-the-loop":
                            try:
                                timeout_s = max(int(node_timeout_ms), 1) / 1000.0
                            except (TypeError, ValueError):
                                timeout_s = 0.0
                            if timeout_s > 0:
                                try:
                                    result = await asyncio.wait_for(
                                        instance.execute(inputs, state), timeout=timeout_s
                                    )
                                except TimeoutError:
                                    timed_out = True
                                    result = SimulationResult(
                                        output_values={
                                            "result": {
                                                "passed": False,
                                                "timedOut": True,
                                                "error": (
                                                    f"Node {node.id} timed out after "
                                                    f"{node_timeout_ms}ms"
                                                ),
                                            }
                                        },
                                        log_message=(
                                            f"{node.type}: timed out after {node_timeout_ms}ms"
                                        ),
                                        delay_ms=0,
                                    )
                            else:
                                result = await instance.execute(inputs, state)
                        else:
                            result = await instance.execute(inputs, state)
                        if not timed_out:
                            subgraph_id = (
                                node.subgraphId
                                or (node.config or {}).get("subgraphId")
                                or (node.config or {}).get("subgraph")
                            )
                            if subgraph_id:
                                result = await self._augment_with_subgraph(
                                    result, node, state, str(subgraph_id), graph
                                )

                    # Scrub node outputs before they enter state/auto-checkpoints
                    # (Constitution: Security, T689).
                    result.output_values = scrub_secrets(result.output_values)
                    result.log_message = str(scrub_secrets(result.log_message))
                    
                    # CODER-FIRST enforcement: track file writes from CoderNode
                    # and validate compliance per Constitution V, FR-019.
                    if node.type == "coder" and result.output_values.get("files"):
                        files = result.output_values["files"]
                        if isinstance(files, list):
                            for file_op in files:
                                if isinstance(file_op, dict):
                                    path = file_op.get("path", "")
                                    operation = file_op.get("operation", "write")
                                    if path:
                                        self._coder_first_enforcer.record_file_write(
                                            FileOperation(
                                                path=path,
                                                operation=operation,
                                                node_type=node.type,
                                                node_id=node.id,
                                                timestamp=datetime.now().timestamp()
                                            )
                                        )
                    
                    # Single-unit-per-call sizing (FR-019, Constitution V).
                    if node.type == "coder":
                        coder_files = result.output_values.get("files")
                        paths = [
                            str(entry.get("path"))
                            for entry in (coder_files if isinstance(coder_files, list) else [])
                            if isinstance(entry, dict) and entry.get("path")
                        ]
                        for path in paths:
                            self._call_coder_tracker.record_file_operation(path)
                        invocation = self._call_coder_tracker.end_call(paths)
                        if invocation and len(invocation.actual_files) > 1:
                            raise CallCoderSizingError(
                                f"call_coder {invocation.call_id} produced "
                                f"{len(invocation.actual_files)} files; at most 1 is allowed"
                            )
                    if node.type == "planner":
                        self._call_coder_tracker.record_planner_decomposition(
                            result.output_values.get("plan")
                        )
                        planner_violations = [
                            violation
                            for violation in self._call_coder_tracker.validate()["violations"]
                            if violation.startswith("[planner]")
                        ]
                        # Store planner violations for later forced call_coder injection
                        forced_coder_result = None
                        forced_coder_key = None
                        if planner_violations:
                            forced_coder_key = f"forced_coder_for_{node.id}"
                            if not state.get(forced_coder_key, False):
                                # Log the violation
                                get_logger("harness.executor").error(
                                    "coder_first.violation_during_planner",
                                    violations=planner_violations,
                                )
                                
                                # Execute forced call_coder node inline
                                forced_coder_result = await self._execute_forced_call_coder(
                                    node.id, planner_violations, state
                                )
                            else:
                                # Already injected forced call_coder for this planner, fail on subsequent violations
                                raise CallCoderSizingError("; ".join(planner_violations))

                    # Also track file operations from other nodes that might write
                    # (Manipulate, BuildRun, etc.) for CODER-FIRST validation
                    if node.type in ("manipulate", "build-run", "reasoner") and result.output_values.get("result"):
                        result_data = result.output_values["result"]
                        if isinstance(result_data, dict) and result_data.get("path"):
                            path = result_data["path"]
                            operation = result_data.get("operation", "write")
                            self._coder_first_enforcer.record_file_write(
                                FileOperation(
                                    path=path,
                                    operation=operation,
                                    node_type=node.type,
                                    node_id=node.id,
                                    timestamp=datetime.now().timestamp()
                                )
                            )
                    
                    # Update state with node outputs. A verification node that
                    # reports passed=False is routed through the "failure" edge
                    # so the graph can loop back for another attempt.
                    node_status = "completed"
                    if timed_out:
                        node_status = "failed"
                    verification_result = result.output_values.get("result")
                    # New verification outputs use success/failure/always/confidence/error/option handles
                    if isinstance(verification_result, dict) and verification_result.get("passed") is False:
                        node_status = "failed"
                    elif node.type == "verification" and "failure" in result.output_values:
                        # Verification node: failure key present means node failed
                        node_status = "failed"
                    elif node.type == "array-fanout" and "failure" in result.output_values:
                        # Fan-out node: failure key is part of aggregate output, not a node failure
                        pass  # node_status remains "completed"

                    # HITL approval happens inside the wrapper so the node's
                    # final status is part of this step's state update and the
                    # conditional edge router sees it (FR-011).
                    # Delegates to HitlManager for async futures-based approval queue,
                    # timeout handling, and fallback actions (FR-009, FR-016).
                    if node.type == "human-in-the-loop":
                        run_id = str(state.get("run_id", ""))
                        node_config = node.config or {}

                        # Read spec-compliant config (FR-009, FR-016) with legacy fallback
                        approval_timeout_sec = node_config.get("approvalTimeout")
                        if approval_timeout_sec is not None:
                            timeout_ms = int(approval_timeout_sec) * 1000
                        else:
                            timeout_ms = int(node_config.get("timeoutMs", self._hitl_timeout_ms))

                        # Check if spec-compliant approvalFallback is explicitly set in node config
                        has_approval_fallback = "approvalFallback" in node_config
                        approval_fallback_str = str(node_config.get("approvalFallback", "fail")) if has_approval_fallback else None
                        timeout_action = str(node_config.get("timeoutAction", self._hitl_timeout_action))

                        # Parse approval_fallback to enum if valid
                        approval_fallback_enum = None
                        if approval_fallback_str in ("retry", "skip", "fail"):
                            approval_fallback_enum = FallbackAction(approval_fallback_str)

                        operation = result.output_values.get("operation", "unknown")
                        details = result.output_values.get("details", {})

                        if self._hitl_manager is not None:
                            # Use HitlManager for approval coordination
                            # request_approval registers the request and returns a future (not awaited)
                            self._hitl_manager.request_approval(
                                run_id=run_id,
                                node_id=node.id,
                                operation=operation,
                                details=details,
                                timeout_ms=timeout_ms,
                                timeout_action=timeout_action,
                                approval_fallback=approval_fallback_enum,
                            )
                            # Wait for the approval decision
                            fallback_dict = {
                                "approved": False,
                                "fallback": approval_fallback_str if has_approval_fallback and approval_fallback_str in ("retry", "skip", "fail") else None,
                                "reason": f"Approval timed out (fallback: {approval_fallback_str})" if has_approval_fallback else "Approval timed out",
                                "timedOut": True,
                            } if has_approval_fallback else {
                                "approved": timeout_action == "approve",
                                "reason": (
                                    "Approval timed out (escalated to deny)"
                                    if timeout_action == "escalate"
                                    else "Approval timed out"
                                ),
                                "timedOut": True,
                            }
                            decision = await self._hitl_manager.wait_for_approval(
                                run_id=run_id,
                                node_id=node.id,
                                timeout_ms=timeout_ms,
                                fallback=fallback_dict,
                            )
                        else:
                            # Fallback to legacy inline logic if HitlManager not initialized
                            sink_decision = None
                            if self.message_sink is not None:
                                sink_decision = await self.message_sink(
                                    create_message(
                                        ProtocolMessageType.NODE_WAITING_APPROVAL,
                                        NodeWaitingApprovalPayload(
                                            runId=run_id,
                                            nodeId=node.id,
                                            operation=operation,
                                            details=details,
                                            timeoutMs=timeout_ms,
                                            timeoutAction=timeout_action,
                                            approvalFallback=approval_fallback_str if approval_fallback_str in ("retry", "skip", "fail") else None,
                                        ),
                                    )
                                )

                            if timeout_action == "escalate":
                                get_logger("harness.executor").warning(
                                    "hitl.timeout_escalate",
                                    run_id=str(state.get("run_id", "")),
                                    node_id=node.id,
                                )

                            if has_approval_fallback and approval_fallback_str in ("retry", "skip", "fail"):
                                fallback = {
                                    "approved": False,
                                    "fallback": approval_fallback_str,
                                    "reason": f"Approval timed out (fallback: {approval_fallback_str})",
                                    "timedOut": True,
                                }
                            else:
                                fallback = {
                                    "approved": timeout_action == "approve",
                                    "reason": (
                                        "Approval timed out (escalated to deny)"
                                        if timeout_action == "escalate"
                                        else "Approval timed out"
                                    ),
                                    "timedOut": True,
                                }

                            if isinstance(sink_decision, dict):
                                decision = sink_decision
                            else:
                                decision = await self._wait_for_approval(
                                    run_id, node.id, timeout_ms, fallback
                                )

                        # Handle approval decision and fallback actions (FR-009, FR-016)
                        fallback_action = decision.get("fallback")
                        if fallback_action in ("retry", "skip", "fail"):
                            # Spec-compliant fallback behavior
                            if fallback_action == "retry":
                                node_status = "retrying"
                                result = SimulationResult(
                                    output_values={"decision": decision},
                                    log_message="human-in-the-loop: timed out (retrying)",
                                    delay_ms=0,
                                )
                            elif fallback_action == "skip":
                                node_status = "skipped"
                                result = SimulationResult(
                                    output_values={"decision": decision},
                                    log_message="human-in-the-loop: timed out (skipped)",
                                    delay_ms=0,
                                )
                            else:  # "fail"
                                node_status = "failed"
                                result = SimulationResult(
                                    output_values={"decision": decision},
                                    log_message="human-in-the-loop: timed out (failed)",
                                    delay_ms=0,
                                )
                        elif not decision.get("approved", False):
                            # Legacy behavior: denied or timed out without fallback
                            node_status = "failed"
                            result = SimulationResult(
                                output_values={"decision": decision},
                                log_message=(
                                    "human-in-the-loop: timed out (denied)"
                                    if decision.get("timedOut")
                                    else "human-in-the-loop: denied"
                                ),
                                delay_ms=0,
                            )
                        else:
                            # Approved (or modified and re-executed)
                            modified = decision.get("modified")
                            modified_inputs = decision.get("modifiedInputs")
                            if (
                                isinstance(modified, dict) and modified
                            ) or (
                                isinstance(modified_inputs, dict) and modified_inputs
                            ):
                                result = await self._reexecute_with_modifications(
                                    graph, node.id, state, modified, modified_inputs
                                )
                            node_status = "completed"

                    # Record the execution for loop-breaker accounting.
                    self._loop_breakers.record_node_execution(
                        node.id, node.type, node_status
                    )

                    # Return only the channels this node changed. Reducers in
                    # ExecutionState merge concurrent branch updates (FR-003).
                    delta: dict[str, Any] = {
                        "completed_nodes": [node.id],
                        "variables": dict(result.output_values),
                        "node_statuses": {node.id: node_status},
                        "node_outputs": {node.id: dict(result.output_values)},
                        "node_results": {
                            node.id: {
                                "output_values": result.output_values,
                                "log_message": result.log_message,
                                "delay_ms": result.delay_ms,
                                "extra_logs": list(result.extra_logs),
                            }
                        },
                    }
                    if node_status == "failed":
                        delta["failed_nodes"] = [node.id]

                    if node.type == "human-in-the-loop":
                        # Clear the pending marker; the decision is final.
                        delta["approval_pending"] = None

                    # Merge forced call_coder outputs if any (CODER-FIRST violation injection)
                    if node.type == "planner" and forced_coder_result is not None:
                        forced_outputs = forced_coder_result.output_values
                        forced_node_id = f"forced-coder-{node.id}"
                        delta["variables"].update(forced_outputs)
                        delta["node_outputs"][forced_node_id] = forced_outputs
                        delta["node_results"][forced_node_id] = {
                            "output_values": forced_outputs,
                            "log_message": forced_coder_result.log_message,
                            "delay_ms": forced_coder_result.delay_ms,
                            "extra_logs": list(forced_coder_result.extra_logs),
                        }
                        delta["completed_nodes"].append(forced_node_id)
                        delta["node_statuses"][forced_node_id] = "completed"
                        # Mark that we've injected forced call_coder for this planner
                        if forced_coder_key:
                            delta[forced_coder_key] = True
                        # Clear planner violations since they've been handled by forced injection
                        self._call_coder_tracker.clear_planner_violations()

                    return delta  # type: ignore[return-value]

                workflow.add_node(node.id, node_wrapper)

        # Add edges with conditional routing
        self._add_conditional_edges(workflow, graph)

        # Set entry points
        entry_points = graph.metadata.entryPoints if graph.metadata else []
        if not entry_points:
            # Find nodes with no incoming edges that are not dependency joins.
            entry_points = [
                n.id
                for n in graph.nodes
                if n.id not in fanout_group_ids
                and not n.dependsOn
                and not any(e.target == n.id for e in graph.edges)
            ]
        
        # Fan out from START to every entry point (or the single resume entry).
        if entry_override:
            workflow.add_edge(START, entry_override)
        else:
            for entry_point in entry_points:
                workflow.add_edge(START, entry_point)

        return workflow

    def _fanout_group_ids(self, graph: GraphDefinition) -> set[str]:
        """Ids of nodes tagged into a valid fan-out group (FR-075)."""
        expander = FanoutExpander()
        ids: set[str] = set()
        for node in graph.nodes:
            if node.type.value != "array-fanout":
                continue
            resolution = expander.resolve_group(graph, node.id)
            if resolution.valid:
                ids.update(resolution.group_node_ids)
        return ids

    def _add_conditional_edges(self, workflow: StateGraph[ExecutionState], graph: GraphDefinition) -> None:
        """Add conditional edges based on edge conditions (success/failure/retry/always).

        Nodes that declare ``dependsOn`` are additionally wired from each
        dependency. LangGraph runs the dependencies concurrently (bounded by
        ``execution.maxParallelNodes`` in the node wrapper) and waits for every
        incoming edge before running the dependent node — the synchronization
        barrier required by FR-003.
        """
        # Build adjacency with conditions
        fanout_ids = self._fanout_group_ids(graph)
        edge_map: dict[str, list[GraphEdge]] = {}
        for edge in graph.edges:
            if edge.source in fanout_ids or edge.target in fanout_ids:
                continue
            if edge.source not in edge_map:
                edge_map[edge.source] = []
            edge_map[edge.source].append(edge)

        depends_map: dict[str, list[str]] = {
            node.id: [dep for dep in (node.dependsOn or []) if dep not in fanout_ids]
            for node in graph.nodes
            if node.id not in fanout_ids
        }
        node_ids = {node.id for node in graph.nodes if node.id not in fanout_ids}
        has_dependents = {
            dep_id for deps in depends_map.values() for dep_id in deps
        }

        # For each node, add conditional routing
        for node in graph.nodes:
            if node.id in fanout_ids:
                continue
            edges = edge_map.get(node.id, [])
            if not edges:
                # No outgoing edges - connect to END unless the node is a
                # dependency that is wired later to its dependent nodes.
                if node.id not in has_dependents:
                    workflow.add_edge(node.id, END)
                continue

            if len(edges) == 1 and edges[0].condition == "success" and not edges[0].loop:
                # Simple success edge
                workflow.add_edge(node.id, edges[0].target)
                continue

            # Multiple edges or non-success conditions - use conditional routing
            def create_router(edges: list[GraphEdge], node_id: str) -> Callable[[ExecutionState], str]:
                def router(state: ExecutionState) -> str:
                    # Determine which edge to take based on node status,
                    # honouring runtime overrides (denied HITL, etc.).
                    run_id = str(state.get("run_id", ""))
                    node_status = self._status_overrides.get(
                        (run_id, node_id),
                        state.get("node_statuses", {}).get(node_id, "completed"),
                    )

                    # Check edges in priority order: failure > retry > success > always
                    for edge in edges:
                        edge_matches = (
                            (edge.condition == "failure" and node_status == "failed") or
                            (edge.condition == "retry" and node_status in ("failed", "retrying")) or
                            (edge.condition == "success" and node_status in ("completed", "skipped")) or
                            (edge.condition == "always")
                        )
                        if edge_matches:
                            # Check loop breaker limits for loop edges (FR-006, Constitution IV)
                            if edge.loop:
                                target_node_id = edge.target
                                # Get per-edge loop breaker config
                                edge_loop_breaker = getattr(edge, "loopBreaker", None)
                                max_iterations = edge_loop_breaker.get("maxIterations") if isinstance(edge_loop_breaker, dict) else None
                                
                                # Check loop iteration limit
                                limit_check = self._loop_breakers.check_loop_iteration_limit(target_node_id, max_iterations)
                                if not limit_check.get("allowed", True):
                                    if limit_check.get("halt", False):
                                        # Hard limit reached - halt execution by raising error
                                        get_logger("harness.executor").error(
                                            "loop_breaker.hard_limit",
                                            target_node=target_node_id,
                                            iteration=limit_check.get("reason"),
                                        )
                                        raise LoopBreakerError(
                                            "LoopHardLimit",
                                            f"Loop hard limit reached for '{target_node_id}': {limit_check.get('reason')}"
                                        )
                                    else:
                                        # Soft limit reached - force verification injection
                                        # For now, we allow the loop to continue but log the forced verification
                                        # In a full implementation, this would inject a synthetic verification node
                                        get_logger("harness.executor").warning(
                                            "loop_breaker.soft_limit",
                                            target_node=target_node_id,
                                            iteration=self._loop_breakers.get_loop_iteration_count(target_node_id),
                                        )
                                        # Record the loop iteration
                                        self._loop_breakers.record_loop_iteration(target_node_id)
                                        # Continue with the loop edge
                                        return edge.target
                                else:
                                    # Record the loop iteration
                                    self._loop_breakers.record_loop_iteration(target_node_id)
                            return edge.target

                    # Default to first success edge or END
                    for edge in edges:
                        if edge.condition in ("success", "always"):
                            return edge.target
                    return END

                return router  # noqa: B023

            router = create_router(edges, node.id)
            workflow.add_conditional_edges(node.id, router, [e.target for e in edges] + [END])

        # Add the implicit dependsOn edges last so dependent nodes join on all
        # of their dependencies (synchronization barrier).
        for node in graph.nodes:
            for dep_id in depends_map.get(node.id, []):
                if dep_id in node_ids:
                    workflow.add_edge(dep_id, node.id)

    @staticmethod
    def _next_after_state(
        graph: GraphDefinition, state: dict[str, Any]
    ) -> str | None:
        """Return the node that should run after a checkpointed state."""
        completed = state.get("completed_nodes") or []
        if not completed:
            entry_points = graph.metadata.entryPoints if graph.metadata else []
            if not entry_points:
                entry_points = [
                    node.id
                    for node in graph.nodes
                    if not node.dependsOn
                    and not any(edge.target == node.id for edge in graph.edges)
                ]
            return entry_points[0] if entry_points else None

        last = completed[-1]
        status = (state.get("node_statuses") or {}).get(last, "completed")
        outgoing = [edge for edge in graph.edges if edge.source == last]
        for condition in ("failure", "retry", "success", "always"):
            for edge in outgoing:
                if edge.condition != condition:
                    continue
                if condition == "failure" and status != "failed":
                    continue
                if condition == "retry" and status not in ("failed", "retrying"):
                    continue
                if condition == "success" and status not in ("completed", "skipped"):
                    continue
                return edge.target

        # Parallel fan-out: resume an uncompleted node whose dependencies and
        # incoming edges are satisfied (synchronization barrier aware).
        completed_set = set(completed)
        for node in graph.nodes:
            if node.id in completed_set:
                continue
            dependencies = node.dependsOn or []
            incoming = [edge.source for edge in graph.edges if edge.target == node.id]
            if all(dep in completed_set for dep in dependencies) and all(
                source in completed_set for source in incoming
            ):
                return node.id
        return None

    async def _reexecute_with_modifications(
        self,
        graph: GraphDefinition,
        node_id: str,
        state: ExecutionState,
        modified_config: dict[str, Any] | None,
        modified_inputs: dict[str, Any] | None,
    ) -> SimulationResult:
        """Re-execute a node with user-supplied config/inputs (FR-011(3))."""
        node = next((candidate for candidate in graph.nodes if candidate.id == node_id), None)
        if node is None:
            raise LoopBreakerError("Modify", f"Node '{node_id}' not found")

        node_class = get_node_class(node.type)
        if node_class is None:
            raise LoopBreakerError("Modify", f"Unknown node type '{node.type}'")

        updated_node = node.model_copy(
            update={
                "config": {**(node.config or {}), **(modified_config or {})},
                "inputValues": {**(node.inputValues or {}), **(modified_inputs or {})},
            }
        )
        instance = node_class(updated_node)
        inputs = self._gather_inputs(state, updated_node, graph)

        # Force the post-approval HITL branch so the re-execution logs the
        # approved outcome instead of asking for approval again.
        context: dict[str, Any] = dict(state)
        if node.type == "human-in-the-loop":
            context["_hitl_state"] = {"call_count": 1}
        return cast(SimulationResult, await instance.execute(inputs, context))

    async def _execute_forced_call_coder(
        self,
        planner_node_id: str,
        violations: list[str],
        state: ExecutionState,
    ) -> SimulationResult | None:
        """Execute a forced call_coder node due to CODER-FIRST violation (FR-014, Constitution V)."""
        forced_node_id = f"forced-coder-{planner_node_id}"
        get_logger("harness.executor").info(
            "coder_first.forced_injection",
            forced_node_id=forced_node_id,
            planner_node_id=planner_node_id,
            violations=violations,
        )

        # Create a synthetic coder node for the forced execution
        forced_node = GraphNode(
            id=forced_node_id,
            type="coder",
            position={"x": 0, "y": 0},
            config={
                "reason": f"Forced call_coder due to planner violation: {'; '.join(violations)}",
                "enforceSingleUnit": True,
            },
            inputValues={},
        )

        node_class = get_node_class("coder")
        if node_class is None:
            return None

        instance = node_class(forced_node)
        inputs = self._gather_inputs(state, forced_node, None)
        # Force single-unit execution
        inputs["_forced_coder"] = True
        inputs["_single_unit"] = True

        try:
            # Start call_coder tracking for forced coder (single-unit per call)
            call_id = f"forced-call-{forced_node_id}-{int(datetime.now().timestamp() * 1000)}"
            self._call_coder_tracker.start_call(call_id, [])
            
            result = await instance.execute(inputs, state)
            
            # Track file operations from forced coder for CODER-FIRST
            if result.output_values.get("files"):
                files = result.output_values["files"]
                if isinstance(files, list):
                    for file_op in files:
                        if isinstance(file_op, dict):
                            path = file_op.get("path", "")
                            operation = file_op.get("operation", "write")
                            if path:
                                self._coder_first_enforcer.record_file_write(
                                    FileOperation(
                                        path=path,
                                        operation=operation,
                                        node_type="coder",
                                        node_id=forced_node_id,
                                        timestamp=datetime.now().timestamp()
                                    )
                                )
                                # Track for call_coder single-unit sizing
                                self._call_coder_tracker.record_file_operation(path)
                    
                    # End the forced call_coder call
                    paths = [
                        str(entry.get("path"))
                        for entry in files
                        if isinstance(entry, dict) and entry.get("path")
                    ]
                    self._call_coder_tracker.end_call(paths)
            
            return result
        except Exception as e:
            get_logger("harness.executor").error(
                "coder_first.forced_injection_failed",
                forced_node_id=forced_node_id,
                error=str(e),
            )
            return None

    async def _augment_with_subgraph(
        self,
        result: SimulationResult,
        node: GraphNode,
        state: ExecutionState,
        subgraph_id: str,
        graph: GraphDefinition | None = None,
    ) -> SimulationResult:
        """Execute a node's referenced subgraph and merge its results (FR-010)."""
        subgraph = self._subgraph_runner.load_subgraph(subgraph_id)
        if subgraph is None:
            result.output_values["subgraphError"] = f"Subgraph not found: {subgraph_id}"
            result.output_values["result"] = {
                "passed": False,
                "error": f"Subgraph not found: {subgraph_id}",
            }
            return result

        config = node.config or {}
        input_mapping = config.get("inputMapping") or config.get("input_mapping")
        output_mapping = config.get("outputMapping") or config.get("output_mapping")
        timeout_ms = int(config.get("timeoutMs", self._hitl_timeout_ms))

        # Planner two-phase execution: run the per-step subgraph once for each
        # plan step produced by the PlannerNode.
        steps: list[Any | None] = [None]
        if node.type == "subagent-spawner":
            plan = (state.get("variables") or {}).get("plan")
            if isinstance(plan, dict) and isinstance(plan.get("steps"), list):
                steps = list(plan["steps"]) or [None]

        inputs = self._gather_inputs(state, node, graph)
        all_logs: list[dict[str, Any]] = []
        all_checkpoints: list[str] = []
        outputs: dict[str, Any] = {}

        for index, step in enumerate(steps):
            step_inputs = dict(inputs)
            if step is not None:
                step_inputs["step"] = step
                step_inputs["stepIndex"] = index
            sub_result = await self._subgraph_runner.execute(
                subgraph,
                step_inputs,
                str(state.get("run_id", "")),
                node.id,
                input_mapping if isinstance(input_mapping, dict) else None,
                output_mapping if isinstance(output_mapping, dict) else None,
                timeout_ms,
            )
            all_logs.extend(sub_result.logs)
            all_checkpoints.extend(sub_result.checkpoints)
            if not sub_result.success:
                result.output_values["subgraphError"] = sub_result.error
                result.output_values["result"] = {
                    "passed": False,
                    "error": sub_result.error,
                    "timedOut": sub_result.timed_out,
                }
                break
            outputs.update(sub_result.outputs)

        result.output_values["subgraphLogs"] = all_logs
        result.output_values["subgraphCheckpoints"] = all_checkpoints
        result.output_values["subgraphOutputs"] = outputs
        if "subgraphError" not in result.output_values:
            result.output_values["subgraphCompleted"] = True
        return result

    def _gather_inputs(
        self,
        state: ExecutionState,
        node: GraphNode,
        graph: GraphDefinition | None = None,
    ) -> dict[str, Any]:
        """Gather inputs for a node from state and incoming edge mappings.

        Backward-compatible flattened variables are used only when the port has
        no explicit edge value; explicit port-to-port mappings win (parity with
        the TypeScript executor's `gatherInputs`).
        """
        inputs: dict[str, Any] = {}
        if node.inputValues:
            inputs.update(node.inputValues)

        for key, value in state.get("variables", {}).items():
            if key not in inputs:
                inputs[key] = value

        if graph is not None:
            outputs = state.get("node_outputs", {}) or {}
            statuses = state.get("node_statuses", {}) or {}
            execution_log = state.get("execution_log", []) or []
            for edge in graph.edges:
                if edge.target != node.id or not edge.sourceHandle:
                    continue
                status = statuses.get(edge.source)
                condition = edge.condition.value if hasattr(edge.condition, "value") else edge.condition
                if condition == "success" and status not in (None, "completed", "skipped"):
                    continue
                if condition == "failure" and status != "failed":
                    continue
                if condition == "retry" and status not in ("failed", "retrying"):
                    continue
                value = (outputs.get(edge.source) or {}).get(edge.sourceHandle)
                if value is None:
                    continue
                inputs[edge.targetHandle or edge.sourceHandle] = value

                # Context flow control via edge.contextMode
                context_mode = edge.contextMode
                context_keys = edge.contextKeys
                include_last_message = edge.includeLastMessage

                context_to_pass: dict[str, Any] = {}

                if context_mode == 'full':
                    for key, value in state.get("variables", {}).items():
                        if key not in inputs:
                            inputs[key] = value
                elif context_mode == 'lastMessage':
                    last_log = next(
                        (log for log in reversed(execution_log)
                         if log.get("nodeId") == edge.source),
                        None
                    )
                    if last_log:
                        inputs["__lastMessage"] = last_log.get("message")
                        inputs["__lastLogTimestamp"] = last_log.get("timestamp")
                        inputs["__lastLogNodeId"] = last_log.get("nodeId")
                elif context_mode == 'custom':
                    for key in edge.contextKeys:
                        if key in state.get("variables", {}) and key not in inputs:
                            inputs[key] = state["variables"][key]
                elif context_mode == 'none':
                    pass  # No context passed

                if edge.includeLastMessage:
                    last_log = next(
                        (log for log in reversed(execution_log)
                         if log.get("nodeId") == edge.source),
                        None
                    )
                    if last_log:
                        inputs["__lastMessage"] = last_log.get("message")
                        inputs["__lastLogTimestamp"] = last_log.get("timestamp")
                        inputs["__lastLogNodeId"] = last_log.get("nodeId")

        return inputs

    def _get_node_type(self, graph: GraphDefinition, node_id: str) -> str:
        """Get node type from graph."""
        for node in graph.nodes:
            if node.id == node_id:
                return node.type
        return "unknown"

    def _get_node_config(self, graph: GraphDefinition, node_id: str) -> dict[str, Any]:
        """Get node config from graph."""
        for node in graph.nodes:
            if node.id == node_id:
                return node.config or {}
        return {}

    async def _simulate_node(self, graph: GraphDefinition, node_id: str, state: dict[str, Any]) -> SimulationResult:
        """Simulate node execution for Phase 1."""
        
        node_type = self._get_node_type(graph, node_id)
        node_class = get_node_class(node_type)
        
        if node_class and issubclass(node_class, BaseNode):
            # Use actual node implementation
            node_obj = next((n for n in graph.nodes if n.id == node_id), None)
            if node_obj:
                instance = node_class(node_obj)
                inputs = self._gather_inputs(cast(ExecutionState, state), node_obj, graph)
                return await instance.execute(inputs, state)
        
        # Fallback simulation
        delay_ms = 100
        log_messages = {
            "prompt-engineer": "prompt engineer(user prompt + Q&A)",
            "planner": "planner produced a plan",
            "reasoner": "reasoner reasoned",
            "coder": "coder called",
            "verification": "verification first fail",
            "file-getter": "get-file read",
            "user-interaction": "user interaction",
            "manipulate": "manipulate wrote file",
            "build-run": "build-run executed",
            "task-planner": "task-planner updated todo",
            "subagent-spawner": 'subagent spawned: "Write tests for Matrix" (isolated)',
            "skill-loader": 'skill loaded: "python-oop" (frontmatter)',
            "memory-manager": "memory loaded: AGENTS.md",
            "context-manager": "context: repo map built (247 symbols)",
            "human-in-the-loop": "human-in-the-loop: awaiting approval for edit_file(matrix.py)",
        }
        
        return SimulationResult(
            output_values={},
            log_message=log_messages.get(node_type, f"{node_type} executed"),
            delay_ms=delay_ms,
        )


async def create_graph_executor(project_root: str) -> GraphExecutor:
    """Factory function to create GraphExecutor."""
    return GraphExecutor(project_root)