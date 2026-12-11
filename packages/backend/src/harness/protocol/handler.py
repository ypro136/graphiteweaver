"""Protocol message handler with all message type handlers."""

import asyncio
import contextlib
import json
import os
import shutil
import sys
import uuid
from collections.abc import AsyncGenerator
from pathlib import Path
from typing import Any, cast

import yaml

from ..config.loader import load_config
from ..graph.checkpoint import CheckpointManager
from ..graph.executor import GraphExecutor
from ..graph.validation import GraphValidator
from ..skills import discover_skills, load_skill
from ..utils.logging import get_logger
from .messages import (
    CheckpointInfo,
    ConfigCurrentPayload,
    DiscoveredSkill,
    GraphAckPayload,
    GraphCompletedPayload,
    GraphExecutePayload,
    GraphFailedPayload,
    GraphPausedPayload,
    GraphSavedPayload,
    GraphStartedPayload,
    GraphValidatePayload,
    HealthStatusPayload,
    NodeApprovePayload,
    NodeDenyPayload,
    NodeModifyPayload,
    NodeRetryingPayload,
    ProjectInfo,
    ProtocolError,
    ProtocolMessage,
    ProtocolMessageType,
    create_error_message,
    create_message,
)


def _deep_get(data: dict[str, Any], path: str) -> Any:
    """Return a nested value using dot notation."""
    current: Any = data
    for key in path.split("."):
        if not isinstance(current, dict) or key not in current:
            return None
        current = current[key]
    return current


def _deep_set(data: dict[str, Any], path: str, value: Any) -> None:
    """Set a nested value using dot notation."""
    keys = path.split(".")
    current: dict[str, Any] = data
    for key in keys[:-1]:
        child = current.get(key)
        if not isinstance(child, dict):
            child = {}
            current[key] = child
        current = child
    current[keys[-1]] = value


def _deep_unset(data: dict[str, Any], path: str) -> bool:
    """Remove a nested value using dot notation. Returns True if removed."""
    keys = path.split(".")
    current: Any = data
    for key in keys[:-1]:
        if not isinstance(current, dict) or key not in current:
            return False
        current = current[key]
    if isinstance(current, dict) and keys[-1] in current:
        del current[keys[-1]]
        return True
    return False


SUPPORTED_PROTOCOL_VERSIONS = {1}


def _check_protocol_version(message: ProtocolMessage) -> ProtocolMessage | None:
    version = int(getattr(message, "protocolVersion", 1))
    if version not in SUPPORTED_PROTOCOL_VERSIONS:
        error = create_error_message(
            "PROTOCOL_VERSION_UNSUPPORTED",
            f"Unsupported protocol version {version}; supported: {sorted(SUPPORTED_PROTOCOL_VERSIONS)}",
            recoverable=False,
        )
        error.requestId = message.id
        return error
    return None


class MessageHandler:
    """Handles incoming protocol messages and routes to appropriate handlers."""

    def __init__(self, project_root: str | None = None):
        self.project_root = project_root or os.getcwd()
        self.graph_executor = GraphExecutor(self.project_root)
        self.checkpoint_manager = CheckpointManager(self.project_root)
        self.active_runs: dict[str, dict[str, Any]] = {}
        self.failed_runs: dict[str, dict[str, Any]] = {}
        self.log_subscribers: dict[str, list[asyncio.Queue]] = {}
        self.on_log_subscriber: Any | None = None
        # Optional callback used by the daemon to restart a failed run from a
        # checkpoint when a node:retry request is received.
        self.on_retry: Any | None = None
        
        # Register all handlers
        self.handlers: dict[ProtocolMessageType, Any] = {}
        self._register_handlers()

    def _register_handlers(self) -> None:
        """Register all protocol message handlers."""
        # Graph execution
        self.register_handler(ProtocolMessageType.GRAPH_EXECUTE, self.handle_graph_execute)
        self.register_handler(ProtocolMessageType.GRAPH_PAUSE, self.handle_graph_pause)
        self.register_handler(ProtocolMessageType.GRAPH_RESUME, self.handle_graph_resume)
        self.register_handler(ProtocolMessageType.GRAPH_STOP, self.handle_graph_stop)
        self.register_handler(ProtocolMessageType.GRAPH_STEP, self.handle_graph_step)
        self.register_handler(ProtocolMessageType.GRAPH_VALIDATE, self.handle_graph_validate)
        self.register_handler(ProtocolMessageType.GRAPH_SAVE, self.handle_graph_save)
        self.register_handler(ProtocolMessageType.GRAPH_LOAD, self.handle_graph_load)
        
        # Node control
        self.register_handler(ProtocolMessageType.NODE_RETRY, self.handle_node_retry)
        self.register_handler(ProtocolMessageType.NODE_APPROVE, self.handle_node_approve)
        self.register_handler(ProtocolMessageType.NODE_DENY, self.handle_node_deny)
        self.register_handler(ProtocolMessageType.NODE_MODIFY, self.handle_node_modify)
        
        # Configuration
        self.register_handler(ProtocolMessageType.CONFIG_GET, self.handle_config_get)
        self.register_handler(ProtocolMessageType.CONFIG_SET, self.handle_config_set)
        self.register_handler(ProtocolMessageType.CONFIG_VALIDATE, self.handle_config_validate)
        self.register_handler(ProtocolMessageType.CONFIG_UNSET, self.handle_config_unset)
        
        # Project management
        self.register_handler(ProtocolMessageType.PROJECT_CREATE, self.handle_project_create)
        self.register_handler(ProtocolMessageType.PROJECT_LIST, self.handle_project_list)
        self.register_handler(ProtocolMessageType.PROJECT_OPEN, self.handle_project_open)
        self.register_handler(ProtocolMessageType.PROJECT_CLOSE, self.handle_project_close)
        self.register_handler(ProtocolMessageType.PROJECT_GRAPH, self.handle_project_graph)
        self.register_handler(ProtocolMessageType.PROJECT_DELETE, self.handle_project_delete)
        
        # Skills
        self.register_handler(ProtocolMessageType.SKILL_DISCOVER, self.handle_skill_discover)
        self.register_handler(ProtocolMessageType.SKILL_LOAD, self.handle_skill_load)
        
        # Checkpoints
        self.register_handler(ProtocolMessageType.CHECKPOINT_LIST, self.handle_checkpoint_list)
        self.register_handler(ProtocolMessageType.CHECKPOINT_SHOW, self.handle_checkpoint_show)
        self.register_handler(ProtocolMessageType.CHECKPOINT_RESTORE, self.handle_checkpoint_restore)
        self.register_handler(ProtocolMessageType.CHECKPOINT_DELETE, self.handle_checkpoint_delete)
        self.register_handler(ProtocolMessageType.CHECKPOINT_PRUNE, self.handle_checkpoint_prune)
        
        # Log streaming
        self.register_handler(ProtocolMessageType.LOG_SUBSCRIBE, self.handle_log_subscribe)
        self.register_handler(ProtocolMessageType.LOG_UNSUBSCRIBE, self.handle_log_unsubscribe)
        
        # Health
        self.register_handler(ProtocolMessageType.HEALTH_CHECK, self.handle_health_check)

    def register_handler(self, message_type: ProtocolMessageType, handler: Any) -> None:
        """Register a handler for a message type."""
        self.handlers[message_type] = handler

    async def handle(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle an incoming message and return response if needed."""
        version_error = _check_protocol_version(message)
        if version_error is not None:
            return version_error

        handler = self.handlers.get(message.type)
        if handler:
            try:
                response = await handler(message)
                if response is not None:
                    # Correlate the response with the originating request.
                    response.requestId = message.id
                return cast(ProtocolMessage | None, response)
            except Exception as e:
                error = create_error_message("INTERNAL_ERROR", f"Handler error: {str(e)}", recoverable=True)
                error.requestId = message.id
                return error
        else:
            error = create_error_message("PROTOCOL_MESSAGE_UNKNOWN", f"Unknown message type: {message.type}", recoverable=True)
            error.requestId = message.id
            return error

    # Graph execution handlers
    async def handle_graph_execute(self, message: ProtocolMessage) -> AsyncGenerator[ProtocolMessage, None]:
        """Handle graph:execute request."""
        version_error = _check_protocol_version(message)
        if version_error is not None:
            yield version_error
            return
        try:
            payload = GraphExecutePayload(**message.payload)
        except Exception as e:
            yield create_error_message("PROTOCOL_VALIDATION_FAILED", f"Invalid graph:execute payload: {str(e)}", recoverable=True)
            return

        # Reuse an explicit run id (used by retry) or create a new one.
        run_id = message.payload.get("runId") or str(uuid.uuid4())
        
        # Load graph (from project or built-in)
        graph = await self._load_graph(payload.graphId, payload.projectRoot)
        if not graph:
            yield create_error_message("GRAPH_NOT_FOUND", f"Graph not found: {payload.graphId}", recoverable=False)
            return

        # Store run info
        self.active_runs[run_id] = {
            "graph_id": payload.graphId,
            "project_root": payload.projectRoot,
            "status": "running",
            "start_time": asyncio.get_event_loop().time(),
        }
        self.log_subscribers.setdefault(run_id, [])

        # Send graph:started
        started_payload = GraphStartedPayload(
            runId=run_id,
            # Report the graph that was actually selected (e.g. planner when
            # HARNESS_PLANNER=1 upgrades single-loop), not just the request id.
            graphId=graph.id,
            entryNodes=[n.id for n in graph.nodes if not any(e.target == n.id for e in graph.edges)],
        )
        yield create_message(ProtocolMessageType.GRAPH_STARTED, started_payload)

        # Execute graph
        terminal_sent = False
        try:
            initial_vars = payload.initialVariables or {}
            if payload.configOverrides:
                initial_vars["_config_overrides"] = payload.configOverrides

            async for event in self.graph_executor.execute(
                graph=graph,
                initial_variables=initial_vars,
                run_id=run_id,
                resume_from_checkpoint=payload.resumeFromCheckpoint,
            ):
                # Forward protocol messages from executor
                if isinstance(event, ProtocolMessage):
                    self._publish(run_id, event)
                    if event.type in (
                        ProtocolMessageType.GRAPH_COMPLETED,
                        ProtocolMessageType.GRAPH_FAILED,
                    ):
                        # The executor owns the single terminal message for the
                        # run; never emit a second one below (FR-005).
                        terminal_sent = True
                    if event.type == ProtocolMessageType.GRAPH_FAILED:
                        # Remember enough to restart from the last checkpoint.
                        failed_payload = event.payload
                        self.failed_runs[run_id] = {
                            "graph_id": getattr(failed_payload, "graphId", payload.graphId),
                            "project_root": payload.projectRoot,
                            "failed_node_id": getattr(failed_payload, "failedNodeId", None),
                            "last_checkpoint_id": getattr(failed_payload, "lastCheckpointId", None),
                            "status": "failed",
                        }
                    yield event
                else:
                    # Convert dict events to protocol messages
                    yield self._format_executor_event(event, run_id, payload.graphId)

            # Graph completed successfully (only when the executor did not
            # already emit a terminal message).
            if not terminal_sent:
                completed_payload = GraphCompletedPayload(
                    runId=run_id,
                    graphId=payload.graphId,
                    finalVariables=self.active_runs[run_id].get("final_variables", {}),
                    executionLog=self.active_runs[run_id].get("execution_log", []),
                    durationMs=int((asyncio.get_event_loop().time() - self.active_runs[run_id]["start_time"]) * 1000),
                    finalCheckpointId=self.active_runs[run_id].get("last_checkpoint_id"),
                )
                yield create_message(ProtocolMessageType.GRAPH_COMPLETED, completed_payload)

        except Exception as e:
            if terminal_sent:
                return
            # Graph failed
            failed_payload = GraphFailedPayload(
                runId=run_id,
                graphId=payload.graphId,
                error=ProtocolError(code="EXECUTION_FAILED", message=str(e), recoverable=False),
                failedNodeId=self.active_runs[run_id].get("current_node_id", "unknown"),
                executionLog=self.active_runs[run_id].get("execution_log", []),
                durationMs=int((asyncio.get_event_loop().time() - self.active_runs[run_id]["start_time"]) * 1000),
                lastCheckpointId=self.active_runs[run_id].get("last_checkpoint_id"),
            )
            yield create_message(ProtocolMessageType.GRAPH_FAILED, failed_payload)
        finally:
            # Cleanup
            self.active_runs.pop(run_id, None)
            self.log_subscribers.pop(run_id, None)

    async def handle_graph_pause(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle graph:pause request - pauses the current graph execution."""
        run_id = message.payload.get("runId")
        if run_id in self.active_runs:
            run_info = self.active_runs[run_id]
            run_info["status"] = "paused"
            run_info["paused_at"] = asyncio.get_event_loop().time()
            # Signal the executor to pause after the current node event completes.
            self.graph_executor.pause(run_id)
            return create_message(
                ProtocolMessageType.GRAPH_PAUSED, GraphPausedPayload(runId=run_id)
            )
        return create_error_message("RUN_NOT_FOUND", f"Run not found: {run_id}", recoverable=True)

    async def handle_graph_resume(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle graph:resume request - resumes a paused graph execution."""
        run_id = message.payload.get("runId")
        if run_id in self.active_runs:
            run_info = self.active_runs[run_id]
            if run_info["status"] == "paused":
                run_info["status"] = "running"
                # Signal the executor to continue from its pause point.
                self.graph_executor.resume(run_id)
                return create_message(
                    ProtocolMessageType.GRAPH_ACK,
                    GraphAckPayload(runId=run_id, action="resume", status="running"),
                )
            return create_error_message("INVALID_STATE", f"Run {run_id} is not paused", recoverable=True)
        return create_error_message("RUN_NOT_FOUND", f"Run not found: {run_id}", recoverable=True)

    async def handle_graph_stop(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle graph:stop request - stops the graph execution completely."""
        run_id = message.payload.get("runId")
        if run_id in self.active_runs:
            run_info = self.active_runs[run_id]
            run_info["status"] = "stopped"
            run_info["stopped_at"] = asyncio.get_event_loop().time()
            # Signal the executor to stop and wake it if paused. The executor
            # emits the single terminal graph:failed (GRAPH_STOPPED) message.
            self.graph_executor.stop(run_id)
            return create_message(
                ProtocolMessageType.GRAPH_ACK,
                GraphAckPayload(runId=run_id, action="stop", status="stopping"),
            )
        return create_error_message("RUN_NOT_FOUND", f"Run not found: {run_id}", recoverable=True)

    async def handle_graph_step(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle graph:step request - execute a single node step for debugging."""
        run_id = message.payload.get("runId")
        if run_id not in self.active_runs:
            return create_error_message("RUN_NOT_FOUND", f"Run not found: {run_id}", recoverable=True)

        run_info = self.active_runs[run_id]
        if run_info["status"] not in ("running", "paused"):
            return create_error_message("INVALID_STATE", f"Run {run_id} is not running or paused (status: {run_info['status']})", recoverable=True)

        # Set step mode - execute one node then pause. Grant exactly one node
        # execution and wake the executor if it is paused.
        run_info["step_mode"] = True
        run_info["status"] = "paused"
        self.graph_executor.step(run_id)
        return create_message(
            ProtocolMessageType.GRAPH_ACK,
            GraphAckPayload(runId=run_id, action="step", status="paused"),
        )

    async def handle_graph_validate(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle graph:validate request."""
        graph_id = message.payload.get("graphId")
        project_root = message.payload.get("projectRoot", self.project_root)

        graph = await self._load_graph(graph_id, project_root)
        if not graph:
            return create_error_message(
                "GRAPH_NOT_FOUND", f"Graph not found: {graph_id}", recoverable=True
            )

        result = GraphValidator.validate(graph)
        payload = GraphValidatePayload(
            valid=result.get("valid", False),
            errors=[
                {"code": "VALIDATION_ERROR", "message": message}
                for message in result.get("errors", [])
            ],
            warnings=[
                {"code": "VALIDATION_WARNING", "message": message}
                for message in result.get("warnings", [])
            ],
        )
        return create_message(ProtocolMessageType.GRAPH_VALIDATE, payload)

    async def handle_graph_save(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Persist a graph definition to ``{project}/.graphiteweaver/graph.json``."""
        from ..graph.schema import GraphDefinition

        graph_payload = message.payload.get("graph")
        project_root = message.payload.get("projectRoot", self.project_root)
        if not isinstance(graph_payload, dict):
            return create_error_message(
                "PROTOCOL_VALIDATION_FAILED", "graph:save requires a graph object", recoverable=True
            )

        try:
            graph = GraphDefinition(**graph_payload)
        except Exception as exc:
            return create_error_message(
                "GRAPH_INVALID", f"Invalid graph definition: {exc}", recoverable=True
            )

        validation = GraphValidator.validate(graph)
        if not validation.get("valid", False):
            return create_error_message(
                "GRAPH_INVALID",
                "Graph validation failed: " + "; ".join(validation.get("errors", [])),
                recoverable=True,
            )

        harness_dir = Path(project_root) / ".graphiteweaver"
        harness_dir.mkdir(parents=True, exist_ok=True)
        graph_path = harness_dir / "graph.json"
        graph_path.write_text(json.dumps(graph.model_dump(), indent=2))

        return create_message(
            ProtocolMessageType.GRAPH_SAVED,
            GraphSavedPayload(success=True, path=str(graph_path), graphId=graph.id),
        )

    async def handle_graph_load(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Load a graph definition from the project or built-in graphs."""
        graph_id = message.payload.get("graphId") or message.payload.get("id")
        project_root = message.payload.get("projectRoot", self.project_root)

        if not graph_id:
            # Load the project graph regardless of its id (desktop startup).
            from ..graph.migration import GraphMigrator
            from ..graph.schema import GraphDefinition

            project_graph = Path(project_root) / ".graphiteweaver" / "graph.json"
            if not project_graph.exists():
                return create_error_message(
                    "GRAPH_NOT_FOUND", f"No project graph at {project_graph}", recoverable=True
                )
            try:
                data = json.loads(project_graph.read_text(encoding="utf-8"))
                project_model = GraphDefinition(**GraphMigrator.migrate(data)["graph"])
                self._log_validation(project_model)
                return create_message(
                    ProtocolMessageType.GRAPH_LOADED, project_model.model_dump()
                )
            except Exception as exc:
                return create_error_message(
                    "GRAPH_INVALID", f"Invalid project graph: {exc}", recoverable=True
                )

        graph = await self._load_graph(graph_id, project_root)
        if not graph:
            return create_error_message(
                "GRAPH_NOT_FOUND", f"Graph not found: {graph_id}", recoverable=True
            )
        return create_message(ProtocolMessageType.GRAPH_LOADED, graph.model_dump())

    # Node control handlers
    async def handle_node_retry(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle node:retry request - retry a failed node."""
        run_id = message.payload.get("runId")
        node_id = message.payload.get("nodeId")

        run_info = self.active_runs.get(run_id) or self.failed_runs.get(run_id)
        if not run_info:
            return create_error_message("RUN_NOT_FOUND", f"Run not found: {run_id}", recoverable=True)

        checkpoint_id = run_info.get("last_checkpoint_id")
        if not checkpoint_id:
            return create_error_message(
                "CHECKPOINT_NOT_FOUND",
                f"No checkpoint available to retry node {node_id}",
                recoverable=True,
            )

        failed_node = run_info.get("failed_node_id")
        if failed_node and node_id != failed_node:
            return create_error_message(
                "INVALID_STATE",
                f"Node {node_id} has not failed, cannot retry",
                recoverable=True,
            )

        # Restart the graph from the last checkpoint. The daemon supplies the
        # callback so the retry runs as a normal background execution.
        if self.on_retry:
            self.on_retry(
                run_info.get("graph_id"),
                run_info.get("project_root", self.project_root),
                checkpoint_id,
                run_id,
            )

        attempts = run_info.setdefault("retry_attempts", {})
        attempts[node_id] = attempts.get(node_id, 0) + 1
        return create_message(
            ProtocolMessageType.NODE_RETRYING,
            NodeRetryingPayload(
                runId=run_id,
                nodeId=node_id,
                attempt=attempts[node_id],
                maxAttempts=max(1, self.graph_executor.max_retries),
                previousError={
                    "message": "Node retry initiated - restoring from checkpoint",
                    "checkpointId": checkpoint_id,
                },
            ),
        )

    async def handle_node_approve(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle node:approve request."""
        try:
            payload = NodeApprovePayload(**message.payload)
        except Exception as e:
            return create_error_message("PROTOCOL_VALIDATION_FAILED", f"Invalid node:approve payload: {str(e)}", recoverable=True)
        
        # Store approval for the waiting node
        run_id = payload.runId
        node_id = payload.nodeId
        
        if run_id in self.active_runs:
            self.active_runs[run_id].setdefault("approvals", {})[node_id] = {
                "approved": True,
                "modified_config": payload.modifiedConfig,
                "modified_inputs": payload.modifiedInputValues,
            }
            # Signal the waiting node through the executor's approval future.
            self.graph_executor.resolve_approval(
                run_id,
                node_id,
                {
                    "approved": True,
                    "modified": payload.modifiedConfig,
                    "modifiedInputs": payload.modifiedInputValues,
                },
            )
            return create_message(ProtocolMessageType.NODE_COMPLETED, {"runId": run_id, "nodeId": node_id})
        
        return create_error_message("RUN_NOT_FOUND", f"Run not found: {run_id}", recoverable=True)

    async def handle_node_deny(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle node:deny request."""
        try:
            payload = NodeDenyPayload(**message.payload)
        except Exception as e:
            return create_error_message("PROTOCOL_VALIDATION_FAILED", f"Invalid node:deny payload: {str(e)}", recoverable=True)
        
        run_id = payload.runId
        node_id = payload.nodeId
        
        if run_id in self.active_runs:
            self.active_runs[run_id].setdefault("approvals", {})[node_id] = {
                "approved": False,
                "reason": payload.reason,
            }
            self.graph_executor.resolve_approval(
                run_id, node_id, {"approved": False, "reason": payload.reason}
            )
            return create_message(
                ProtocolMessageType.NODE_FAILED,
                {
                    "runId": run_id,
                    "nodeId": node_id,
                    "error": ProtocolError(
                        code="NODE_DENIED",
                        message=payload.reason,
                        recoverable=True,
                    ),
                    "retryable": False,
                },
            )
        
        return create_error_message("RUN_NOT_FOUND", f"Run not found: {run_id}", recoverable=True)

    async def handle_node_modify(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle node:modify request."""
        try:
            payload = NodeModifyPayload(**message.payload)
        except Exception as e:
            return create_error_message("PROTOCOL_VALIDATION_FAILED", f"Invalid node:modify payload: {str(e)}", recoverable=True)
        
        run_id = payload.runId
        node_id = payload.nodeId
        
        if run_id in self.active_runs:
            self.active_runs[run_id].setdefault("approvals", {})[node_id] = {
                "approved": True,
                "modified_config": payload.modifiedConfig,
                "modified_inputs": payload.modifiedInputValues,
            }
            self.graph_executor.resolve_approval(
                run_id,
                node_id,
                {
                    "approved": True,
                    "modified": payload.modifiedConfig,
                    "modifiedInputs": payload.modifiedInputValues,
                },
            )
            return create_message(ProtocolMessageType.NODE_COMPLETED, {"runId": run_id, "nodeId": node_id})
        
        return create_error_message("RUN_NOT_FOUND", f"Run not found: {run_id}", recoverable=True)

    @staticmethod
    def _secure_config_mode(path: Path) -> None:
        with contextlib.suppress(OSError):
            os.chmod(path, 0o600)

    # Configuration handlers
    async def handle_config_get(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle config:get request, including source attribution."""
        project_root = message.payload.get("projectRoot", self.project_root)
        config = load_config(project_root=project_root)
        config_dict = config.model_dump()

        def default_tree(value: Any) -> Any:
            if isinstance(value, dict):
                return {key: default_tree(item) for key, item in value.items()}
            return "default"

        sources: dict[str, Any] = default_tree(config_dict)

        def mark(target: dict[str, Any], data: Any, level: str) -> None:
            if not isinstance(data, dict):
                return
            for key, value in data.items():
                if key not in target:
                    continue
                if isinstance(value, dict) and isinstance(target.get(key), dict):
                    mark(target[key], value, level)
                else:
                    target[key] = level

        global_path = Path.home() / ".config" / "harness" / "config.yaml"
        project_path = Path(project_root) / ".graphiteweaver" / "config.yaml"
        for path, level in ((global_path, "global"), (project_path, "project")):
            try:
                data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
                mark(sources, data, level)
            except (OSError, yaml.YAMLError):
                continue

        # Environment overrides (highest precedence); nested keys are marked
        # individually so `config show` can recurse.
        canonical = {"loopbreakers": "loopBreakers"}
        for name in os.environ:
            if not name.startswith("HARNESS_"):
                continue
            parts = name[8:].lower().split("__")
            section = canonical.get(parts[0], parts[0])
            if section not in sources:
                continue
            if len(parts) == 1:
                sources[section] = "env"
                continue
            target: Any = sources.get(section)
            valid = True
            for part in parts[1:-1]:
                if not isinstance(target, dict) or part not in target:
                    valid = False
                    break
                target = target[part]
            if valid and isinstance(target, dict) and parts[-1] in target:
                target[parts[-1]] = "env"

        payload = ConfigCurrentPayload(config=config_dict, sources=sources)
        return create_message(ProtocolMessageType.CONFIG_CURRENT, payload)

    async def handle_config_set(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle config:set request by writing to the project/global YAML."""
        config_path = message.payload.get("path")
        value = message.payload.get("value")
        if not config_path:
            return create_error_message(
                "PROTOCOL_VALIDATION_FAILED", "config:set requires a path", recoverable=True
            )

        target = self._config_write_path(message.payload.get("projectRoot", self.project_root))
        data = self._read_config_yaml(target)
        _deep_set(data, config_path, value)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(yaml.safe_dump(data, sort_keys=False))
        self._secure_config_mode(target)

        return create_message(
            ProtocolMessageType.CONFIG_CURRENT,
            {
                "config": value,
                "sources": {config_path: str(target)},
                "path": config_path,
                "file": str(target),
            },
        )

    async def handle_config_validate(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle config:validate request."""
        try:
            config = load_config(project_root=self.project_root)
            return create_message(
                ProtocolMessageType.CONFIG_CURRENT,
                {"valid": True, "errors": [], "config": config.model_dump()},
            )
        except Exception as exc:
            return create_message(
                ProtocolMessageType.CONFIG_CURRENT,
                {
                    "valid": False,
                    "errors": [{"code": "CONFIG_INVALID", "message": str(exc)}],
                },
            )

    async def handle_config_unset(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle config:unset request by removing the key from the YAML file."""
        path = message.payload.get("path")
        if not path:
            return create_error_message(
                "PROTOCOL_VALIDATION_FAILED", "config:unset requires a path", recoverable=True
            )

        target = self._config_write_path(message.payload.get("projectRoot", self.project_root))
        data = self._read_config_yaml(target)
        removed = _deep_unset(data, path)
        if removed:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(yaml.safe_dump(data, sort_keys=False))
            self._secure_config_mode(target)

        return create_message(
            ProtocolMessageType.CONFIG_CURRENT,
            {"config": {}, "sources": {}, "unset": path, "removed": removed, "file": str(target)},
        )

    def _config_write_path(self, project_root: str | None) -> Path:
        """Return the YAML file to mutate for a project or global config."""
        if project_root:
            return Path(project_root) / ".graphiteweaver" / "config.yaml"
        return Path.home() / ".config" / "graphiteweaver" / "config.yaml"
    def _read_config_yaml(self, target: Path) -> dict[str, Any]:
        if not target.exists():
            return {}
        try:
            loaded = yaml.safe_load(target.read_text()) or {}
            return loaded if isinstance(loaded, dict) else {}
        except Exception:
            return {}

    # Project handlers
    async def handle_project_create(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle project:create request.

        ``path`` is the project directory itself (matching the CLI contract
        ``graphiteweaver project create my-app ~/projects/my-app``). When omitted the
        project is created under the managed projects directory.
        """
        name = message.payload.get("name")
        path = message.payload.get("path")
        graph_id = message.payload.get("graphId") or "single-loop"

        if not name:
            return create_error_message(
                "PROTOCOL_VALIDATION_FAILED", "project:create requires a name", recoverable=True
            )

        if path:
            project_path = Path(path).expanduser().resolve()
        else:
            project_path = (
                Path.home() / ".local" / "share" / "harness" / "projects" / name
            ).resolve()

        harness_dir = project_path / ".graphiteweaver"
        harness_dir.mkdir(parents=True, exist_ok=True)
        (harness_dir / "skills").mkdir(parents=True, exist_ok=True)

        # Seed the project with a real default graph so it can be edited and run.
        graph_path = harness_dir / "graph.json"
        builtin_path = self._builtin_graph_path(graph_id)
        if builtin_path.exists():
            shutil.copyfile(builtin_path, graph_path)
        else:
            graph_path.write_text(
                json.dumps(
                    {
                        "id": graph_id,
                        "name": graph_id,
                        "version": 1,
                        "nodes": [],
                        "edges": [],
                        "createdAt": int(asyncio.get_event_loop().time() * 1000),
                        "updatedAt": int(asyncio.get_event_loop().time() * 1000),
                    },
                    indent=2,
                )
            )

        (harness_dir / "config.yaml").write_text("version: 1\n")
        (harness_dir / "project.json").write_text(
            json.dumps({"defaultGraph": graph_id}, indent=2)
        )

        project_info = ProjectInfo(
            name=name,
            path=str(project_path),
            graphId=graph_id,
            lastOpened=int(asyncio.get_event_loop().time() * 1000),
            hasGraph=graph_path.exists(),
            hasConfig=True,
        )
        return create_message(ProtocolMessageType.PROJECT_CURRENT, project_info)

    async def handle_project_list(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle project:list request."""
        projects_dir = Path.home() / ".local" / "share" / "harness" / "projects"
        projects = []
        
        if projects_dir.exists():
            for project_path in projects_dir.iterdir():
                if project_path.is_dir():
                    harness_dir = project_path / ".graphiteweaver"
                    graph_id = None
                    metadata_path = harness_dir / "project.json"
                    if metadata_path.exists():
                        try:
                            metadata = json.loads(metadata_path.read_text())
                            graph_id = metadata.get("defaultGraph")
                        except (OSError, ValueError):
                            graph_id = None
                    projects.append(ProjectInfo(
                        name=project_path.name,
                        path=str(project_path),
                        graphId=graph_id,
                        lastOpened=int(asyncio.get_event_loop().time() * 1000),
                        hasGraph=(harness_dir / "graph.json").exists(),
                        hasConfig=(harness_dir / "config.yaml").exists(),
                    ))
        
        return create_message(ProtocolMessageType.PROJECT_LIST_RESULT, projects)

    async def handle_project_open(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle project:open request."""
        name = message.payload.get("name")
        projects_dir = Path.home() / ".local" / "share" / "harness" / "projects"
        if name:
            project_path = projects_dir / name
        else:
            # No name supplied: report on the project the daemon was started in.
            project_path = Path(self.project_root)
            name = project_path.name
        
        if project_path.exists():
            harness_dir = project_path / ".graphiteweaver"
            project_info = ProjectInfo(
                name=name,
                path=str(project_path),
                graphId="default" if (harness_dir / "graph.json").exists() else None,
                lastOpened=int(asyncio.get_event_loop().time() * 1000),
                hasGraph=(harness_dir / "graph.json").exists(),
                hasConfig=(harness_dir / "config.yaml").exists(),
            )
            return create_message(ProtocolMessageType.PROJECT_CURRENT, project_info)
        
        return create_error_message("PROJECT_NOT_FOUND", f"Project not found: {name}", recoverable=True)

    async def handle_project_close(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle project:close request."""
        return create_message(ProtocolMessageType.PROJECT_CURRENT, {"closed": True})

    async def handle_project_graph(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle project:graph request - set the default graph for a project."""
        name = message.payload.get("name")
        graph_id = message.payload.get("graphId")
        project_path_payload = message.payload.get("path")

        projects_dir = Path.home() / ".local" / "share" / "graphiteweaver" / "projects"
        if project_path_payload:
            project_path = Path(project_path_payload).expanduser().resolve()
        elif name:
            project_path = projects_dir / name
        else:
            project_path = Path(self.project_root)

        graphiteweaver_dir = project_path / ".graphiteweaver"
        if not graphiteweaver_dir.exists():
            return create_error_message(
                "PROJECT_NOT_FOUND", f"Project not found: {name or project_path}", recoverable=True
            )

        # Persist the default graph in the project metadata file.
        metadata_path = graphiteweaver_dir / "project.json"
        metadata: dict[str, Any] = {}
        if metadata_path.exists():
            try:
                metadata = json.loads(metadata_path.read_text())
            except (OSError, ValueError):
                metadata = {}
        if graph_id:
            metadata["defaultGraph"] = graph_id
            builtin_path = self._builtin_graph_path(graph_id)
            if builtin_path.exists():
                shutil.copyfile(builtin_path, graphiteweaver_dir / "graph.json")
        metadata_path.write_text(json.dumps(metadata, indent=2))

        project_info = ProjectInfo(
            name=name or project_path.name,
            path=str(project_path),
            graphId=graph_id or metadata.get("defaultGraph"),
            lastOpened=int(asyncio.get_event_loop().time() * 1000),
            hasGraph=(graphiteweaver_dir / "graph.json").exists(),
            hasConfig=(graphiteweaver_dir / "config.yaml").exists(),
        )
        return create_message(ProtocolMessageType.PROJECT_CURRENT, project_info)

    async def handle_project_delete(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Delete a project directory managed by the graphiteweaver."""
        name = message.payload.get("name")
        project_path = message.payload.get("path")
        projects_dir = Path.home() / ".local" / "share" / "graphiteweaver" / "projects"

        if project_path:
            target = Path(project_path).expanduser().resolve()
        elif name:
            target = (projects_dir / name).resolve()
        else:
            return create_error_message(
                "PROTOCOL_VALIDATION_FAILED", "project:delete requires name or path", recoverable=True
            )

        # Only delete directories that live inside the managed projects folder.
        try:
            target.relative_to(projects_dir.resolve())
        except ValueError:
            return create_error_message(
                "PERMISSION_DENIED",
                f"Refusing to delete project outside {projects_dir}",
                recoverable=True,
            )

        if not target.exists():
            return create_error_message(
                "PROJECT_NOT_FOUND", f"Project not found: {target}", recoverable=True
            )

        shutil.rmtree(target)
        return create_message(
            ProtocolMessageType.PROJECT_DELETED,
            {"success": True, "name": target.name, "path": str(target)},
        )

    # Skill handlers
    async def handle_skill_discover(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle skill:discover request."""
        project_root = message.payload.get("projectRoot", self.project_root)
        try:
            cache_ttl = int(load_config(project_root=project_root or self.project_root).skills.cache_ttl)
        except Exception:
            cache_ttl = 3600
        skills = await discover_skills(project_root, cache_ttl=cache_ttl)
        
        # Map source+scope to combined scope field for protocol
        def map_scope(source: str, scope: str) -> str:
            if source == "builtin":
                return "builtin"
            elif source == "graphiteweaver":
                return "global" if scope == "global" else "project"
            elif source == "claude":
                return f"claude-{scope}"
            elif source == "opencode":
                return f"opencode-{scope}"
            else:
                return scope
        
        skill_list = [
            DiscoveredSkill(
                name=s["name"],
                path=s["path"],
                scope=map_scope(s["source"], s["scope"]),
                frontmatter=s["frontmatter"],
                hasContent=s["hasContent"],
            )
            for s in skills
        ]
        
        return create_message(ProtocolMessageType.SKILL_DISCOVERED, skill_list)

    async def handle_skill_load(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle skill:load request."""
        skill_name = message.payload.get("skillName")
        project_root = message.payload.get("projectRoot", self.project_root)
        load_full = message.payload.get("loadFull", False)
        
        skill = await load_skill(skill_name, project_root, load_full)
        if skill:
            return create_message(ProtocolMessageType.SKILL_LOADED, skill)
        else:
            return create_error_message("SKILL_NOT_FOUND", f"Skill not found: {skill_name}", recoverable=True)

    # Checkpoint handlers
    async def handle_checkpoint_list(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle checkpoint:list request."""
        graph_id = message.payload.get("graphId")
        run_id = message.payload.get("runId")
        
        checkpoints = await self.checkpoint_manager.list(graph_id, run_id)
        
        checkpoint_list = [
            CheckpointInfo(
                id=c["id"],
                graphId=c.get("graph_id") or "",
                runId=c.get("run_id") or "",
                nodeId=c.get("node_id") or "",
                createdAt=c["created_at"],
                metadata=c.get("metadata"),
                sizeBytes=c.get("size_bytes", 0),
            )
            for c in checkpoints
        ]
        
        return create_message(ProtocolMessageType.CHECKPOINT_LIST_RESULT, checkpoint_list)

    async def handle_checkpoint_show(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle checkpoint:show request."""
        checkpoint_id = message.payload.get("checkpointId")
        checkpoints = await self.checkpoint_manager.list(None, None)
        for c in checkpoints:
            if c.get("id") == checkpoint_id:
                info = CheckpointInfo(
                    id=c["id"],
                    graphId=c.get("graph_id") or "",
                    runId=c.get("run_id") or "",
                    nodeId=c.get("node_id") or "",
                    createdAt=c.get("created_at", 0),
                    metadata=c.get("metadata"),
                    sizeBytes=c.get("size_bytes", 0),
                )
                return create_message(ProtocolMessageType.CHECKPOINT_SHOW_RESULT, info)
        return create_error_message(
            "CHECKPOINT_NOT_FOUND", f"Checkpoint not found: {checkpoint_id}", recoverable=True
        )

    async def handle_checkpoint_restore(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Return checkpoint state (informational).

        Executing a resume is done by graph:execute with `resumeFromCheckpoint`
        (the CLI `checkpoint restore` does this).
        """
        checkpoint_id = message.payload.get("checkpointId")
        
        state = await self.checkpoint_manager.load(checkpoint_id)
        if state:
            return create_message(ProtocolMessageType.GRAPH_STARTED, {"restored": True, "state": state})
        else:
            return create_error_message("CHECKPOINT_NOT_FOUND", f"Checkpoint not found: {checkpoint_id}", recoverable=True)

    async def handle_checkpoint_delete(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle checkpoint:delete request."""
        checkpoint_id = message.payload.get("checkpointId")
        deleted = await self.checkpoint_manager.delete(checkpoint_id)
        if deleted:
            return create_message(
                ProtocolMessageType.CHECKPOINT_LIST_RESULT, {"deleted": True, "checkpointId": checkpoint_id}
            )
        return create_error_message(
            "CHECKPOINT_NOT_FOUND", f"Checkpoint not found: {checkpoint_id}", recoverable=True
        )

    async def handle_checkpoint_prune(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle checkpoint:prune request."""
        days = message.payload.get("days", 30)
        deleted = await self.checkpoint_manager.prune(int(days))
        return create_message(ProtocolMessageType.CHECKPOINT_LIST_RESULT, {"deleted": deleted})

    def _publish(self, run_id: str, message: ProtocolMessage) -> None:
        """Fan an execution event out to log:subscribe queues (FR-005)."""
        if message.type not in (
            ProtocolMessageType.EXECUTION_LOG,
            ProtocolMessageType.NODE_STARTED,
            ProtocolMessageType.NODE_COMPLETED,
            ProtocolMessageType.NODE_FAILED,
            ProtocolMessageType.NODE_WAITING_APPROVAL,
            ProtocolMessageType.EXECUTION_VARIABLES,
            ProtocolMessageType.EXECUTION_CHECKPOINT,
        ):
            return
        for queue in self.log_subscribers.get(run_id, []):
            with contextlib.suppress(asyncio.QueueFull):
                queue.put_nowait(message)

    # Log handlers
    async def handle_log_subscribe(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle log:subscribe request."""
        run_id = message.payload.get("runId")
        if run_id in self.active_runs:
            queue: asyncio.Queue = asyncio.Queue()
            self.log_subscribers.setdefault(run_id, []).append(queue)
            if self.on_log_subscriber is not None:
                self.on_log_subscriber(queue)
            return create_message(
                ProtocolMessageType.GRAPH_ACK,
                GraphAckPayload(
                    runId=run_id, action="log:subscribe", status="subscribed"
                ),
            )
        return create_error_message("RUN_NOT_FOUND", f"Run not found: {run_id}", recoverable=True)

    async def handle_log_unsubscribe(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle log:unsubscribe request."""
        run_id = message.payload.get("runId")
        if run_id in self.log_subscribers:
            self.log_subscribers[run_id].clear()
        return create_message(
            ProtocolMessageType.GRAPH_ACK,
            GraphAckPayload(
                runId=run_id, action="log:unsubscribe", status="unsubscribed"
            ),
        )

    # Health handler
    async def handle_health_check(self, message: ProtocolMessage) -> ProtocolMessage | None:
        """Handle health:check request."""
        from importlib.metadata import PackageNotFoundError
        from importlib.metadata import version as package_version

        try:
            langgraph_version = package_version("langgraph")
        except PackageNotFoundError:
            langgraph_version = "unknown"
        
        payload = HealthStatusPayload(
            status="healthy",
            backendVersion="0.1.0",
            langGraphVersion=langgraph_version,
            pythonVersion=f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}",
            uptimeSeconds=int(asyncio.get_event_loop().time()),
            activeRuns=len(self.active_runs),
            memoryUsageMb=0,  # Would use psutil
            databaseStatus="connected",
            checkpointStore="sqlite",
        )
        return create_message(ProtocolMessageType.HEALTH_STATUS, payload)

    # Helper methods
    @staticmethod
    def _builtin_graph_path(graph_id: str) -> Path:
        """Return the path to a bundled graph definition."""
        # Accept graph_id with or without .json extension
        if graph_id.endswith(".json"):
            graph_id = graph_id[:-5]
        return (
            Path(__file__).parent.parent.parent.parent.parent.parent
            / "graphs"
            / f"{graph_id}.json"
        )

    @staticmethod
    def _log_validation(graph: Any) -> None:
        """Surface validation errors/warnings on every graph load (FR-017)."""
        logger = get_logger("graphiteweaver.validator")
        result = GraphValidator.validate(graph)
        for warning in result.get("warnings", []):
            logger.warning("graph.validation_warning", graph_id=graph.id, detail=warning)
        for error in result.get("errors", []):
            logger.error("graph.validation_error", graph_id=graph.id, detail=error)

    async def _load_graph(self, graph_id: str, project_root: str) -> Any | None:
        """Load a graph definition from project or built-in with auto-migration."""
        from ..graph.migration import GraphMigrator
        from ..graph.schema import GraphDefinition

        # HARNESS_PLANNER=1 selects the planner graph when the default
        # single-loop mode is requested (FR-018).
        if graph_id == "single-loop" and os.environ.get("HARNESS_PLANNER", "").lower() in (
            "1",
            "true",
            "yes",
        ):
            graph_id = "planner"
        
        # Try project graph first
        project_graph_path = Path(project_root) / ".graphiteweaver" / "graph.json"
        if project_graph_path.exists():
            try:
                data = json.loads(project_graph_path.read_text())
                if data.get("id") == graph_id:
                    # Auto-migrate on load
                    migration_result = GraphMigrator.migrate(data)
                    if migration_result["migrated"]:
                        get_logger("graphiteweaver.migrator").info(
                            "graph.migrated",
                            graph_id=graph_id,
                            source="project",
                            from_version=migration_result["from_version"],
                            to_version=migration_result["to_version"],
                            changes=migration_result["changes"],
                        )
                    graph = GraphDefinition(**migration_result["graph"])
                    self._log_validation(graph)
                    return graph
            except Exception:
                pass
        
        # Try built-in graphs
        builtin_path = self._builtin_graph_path(graph_id)
        if builtin_path.exists():
            try:
                data = json.loads(builtin_path.read_text())
                # Auto-migrate on load
                migration_result = GraphMigrator.migrate(data)
                if migration_result["migrated"]:
                    get_logger("graphiteweaver.migrator").info(
                        "graph.migrated",
                        graph_id=graph_id,
                        source="builtin",
                        from_version=migration_result["from_version"],
                        to_version=migration_result["to_version"],
                        changes=migration_result["changes"],
                    )
                graph = GraphDefinition(**migration_result["graph"])
                self._log_validation(graph)
                return graph
            except Exception:
                pass
        
        return None

    def _format_executor_event(self, event: dict[str, Any], run_id: str, graph_id: str) -> ProtocolMessage:
        """Format executor event as protocol message."""
        # This converts LangGraph events to protocol messages
        # Simplified implementation
        return create_message(ProtocolMessageType.EXECUTION_LOG, event)


# Standalone handler functions for direct use
def handle_graph_execute(message: ProtocolMessage, project_root: str) -> AsyncGenerator[ProtocolMessage, None]:
    """Handle graph:execute - simplified for direct daemon use."""
    handler = MessageHandler(project_root)
    return handler.handle_graph_execute(message)


# Export for daemon
__all__ = ["MessageHandler", "handle_graph_execute"]