"""Tool node implementations for Harness backend - Phase 1 simulation."""

from typing import Any

from .base import BaseNode, SimulationResult
from .simulation_strings import (
    BUILD_RUN_LOG,
    CONTEXT_MANAGER_COMPRESS_LOG,
    CONTEXT_MANAGER_ISOLATE_LOG,
    CONTEXT_MANAGER_REPO_MAP_LOG,
    FILE_GETTER_LOG,
    MANIPULATE_LOG,
    MEMORY_MANAGER_LOAD_LOG,
    MEMORY_MANAGER_OFFLOAD_LOG,
    MEMORY_MANAGER_UPDATE_LOG,
    SKILL_LOADER_FRONTMATTER_LOG,
    SKILL_LOADER_FULL_LOG,
    SUBAGENT_REPORT_LOG,
    SUBAGENT_SPAWNER_LOG,
    TASK_PLANNER_LOG,
    USER_INTERACTION_LOG,
)


class FileGetterNode(BaseNode):
    """File Getter node - reads files, functions, classes, or searches codebase."""

    async def execute(self, inputs: dict[str, Any], context: dict[str, Any]) -> SimulationResult:
        path = inputs.get("path") or self.get_config("path", "unknown")
        return SimulationResult(
            output_values={"content": f"Content of {path}"},
            log_message=FILE_GETTER_LOG,
            delay_ms=50,
        )

    def validate(self) -> bool:
        return True


class UserInteractionNode(BaseNode):
    """User Interaction node - prompts user for input, confirmation, or selection."""

    async def execute(self, inputs: dict[str, Any], context: dict[str, Any]) -> SimulationResult:
        return SimulationResult(
            output_values={"response": "User response"},
            log_message=USER_INTERACTION_LOG,
            delay_ms=1000,
        )

    def validate(self) -> bool:
        return True


class ManipulateNode(BaseNode):
    """Manipulate node - writes, edits, or deletes files."""

    def _resolve_path(self, inputs: dict[str, Any]) -> str:
        """Resolve the target path from inputs, coder output, or config."""
        path = inputs.get("path") or self.get_config("path")
        if not path:
            files = inputs.get("files")
            if isinstance(files, list):
                for candidate in files:
                    if isinstance(candidate, dict) and candidate.get("path"):
                        path = str(candidate["path"])
                        break
        return str(path) if path else "unknown"

    async def execute(self, inputs: dict[str, Any], context: dict[str, Any]) -> SimulationResult:
        operation = self.get_config("operation", "write_file")
        path = self._resolve_path(inputs)
        return SimulationResult(
            output_values={"result": {"success": True, "path": path, "operation": operation}},
            log_message=MANIPULATE_LOG,
            delay_ms=100,
        )

    def validate(self) -> bool:
        return True


class BuildRunNode(BaseNode):
    """Build & Run node - executes build commands, tests, linting."""

    async def execute(self, inputs: dict[str, Any], context: dict[str, Any]) -> SimulationResult:
        return SimulationResult(
            output_values={"stdout": "Tests passed", "stderr": "", "exitCode": 0},
            log_message=BUILD_RUN_LOG,
            delay_ms=500,
        )

    def validate(self) -> bool:
        return True


class TaskPlannerNode(BaseNode):
    """Task Planner node - manages todo list with status tracking."""

    async def execute(self, inputs: dict[str, Any], context: dict[str, Any]) -> SimulationResult:
        tasks = inputs.get("tasks") or self.get_config("tasks", [])
        return SimulationResult(
            output_values={"tasks": tasks},
            log_message=TASK_PLANNER_LOG,
            delay_ms=50,
        )

    def validate(self) -> bool:
        return True


class SubagentSpawnerNode(BaseNode):
    """Subagent Spawner node - spawns isolated subagent for parallel execution."""

    async def execute(self, inputs: dict[str, Any], context: dict[str, Any]) -> SimulationResult:
        return SimulationResult(
            output_values={"report": "Subagent completed task successfully"},
            log_message=SUBAGENT_SPAWNER_LOG,
            delay_ms=1000,
            extra_logs=[SUBAGENT_REPORT_LOG],
        )

    def validate(self) -> bool:
        return True


class SkillLoaderNode(BaseNode):
    """Skill Loader node - loads skills from 7 discovery paths.

    Call count is tracked per-run via context (not class variable) to ensure
    deterministic behavior across graph executions.
    """

    async def execute(self, inputs: dict[str, Any], context: dict[str, Any]) -> SimulationResult:
        # Get per-run call count from context
        skill_state = context.get("_skill_loader_state", {})
        call_count = skill_state.get("call_count", 0) + 1
        skill_state["call_count"] = call_count
        context["_skill_loader_state"] = skill_state

        load_full = self.get_config("loadFull", False)
        skill_name = inputs.get("skillName") or self.get_config("skillName", "unknown")

        if load_full:
            log_message = SKILL_LOADER_FULL_LOG.replace("python-oop", skill_name)
        else:
            log_message = SKILL_LOADER_FRONTMATTER_LOG.replace("python-oop", skill_name)

        return SimulationResult(
            output_values={"skill": {"name": skill_name, "content": "Full content" if load_full else "Frontmatter only"}},
            log_message=log_message,
            delay_ms=100,
        )

    def validate(self) -> bool:
        return True


class MemoryManagerNode(BaseNode):
    """Memory Manager node - manages persistent memory (AGENTS.md)."""

    async def execute(self, inputs: dict[str, Any], context: dict[str, Any]) -> SimulationResult:
        operation = self.get_config("operation", "load")

        if operation == "load":
            return SimulationResult(
                output_values={"memory": "AGENTS.md content"},
                log_message=MEMORY_MANAGER_LOAD_LOG,
                delay_ms=50,
            )
        elif operation == "update":
            return SimulationResult(
                output_values={"memory": "Updated AGENTS.md"},
                log_message=MEMORY_MANAGER_UPDATE_LOG,
                delay_ms=50,
            )
        elif operation == "offload":
            return SimulationResult(
                output_values={"memory": "Offloaded context"},
                log_message=MEMORY_MANAGER_OFFLOAD_LOG,
                delay_ms=50,
            )
        else:
            return SimulationResult(
                output_values={"memory": ""},
                log_message=MEMORY_MANAGER_LOAD_LOG,
                delay_ms=50,
            )

    def validate(self) -> bool:
        return True


class ContextManagerNode(BaseNode):
    """Context Manager node - builds repo map, compresses history, isolates subagent context."""

    async def execute(self, inputs: dict[str, Any], context: dict[str, Any]) -> SimulationResult:
        operation = self.get_config("operation", "build_repo_map")

        if operation == "build_repo_map":
            return SimulationResult(
                output_values={"repoMap": {"symbols": 247}},
                log_message=CONTEXT_MANAGER_REPO_MAP_LOG,
                delay_ms=200,
            )
        elif operation == "compress_history":
            return SimulationResult(
                output_values={"compressedHistory": "Compressed to 40%"},
                log_message=CONTEXT_MANAGER_COMPRESS_LOG,
                delay_ms=100,
            )
        elif operation == "isolate_subagent":
            return SimulationResult(
                output_values={"isolatedContext": {}},
                log_message=CONTEXT_MANAGER_ISOLATE_LOG,
                delay_ms=50,
            )
        else:
            return SimulationResult(
                output_values={"context": {}},
                log_message=CONTEXT_MANAGER_REPO_MAP_LOG,
                delay_ms=200,
            )

    def validate(self) -> bool:
        return True