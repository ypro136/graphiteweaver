"""Agent node implementations for Harness backend - Phase 1 simulation."""

from typing import Any

from .base import BaseNode, SimulationResult
from .simulation_strings import (
    CODER_LOG,
    PLANNER_LOG,
    PROMPT_ENGINEER_LOG,
    REASONER_LOG,
    VERIFICATION_FIRST_FAIL,
    VERIFICATION_VERIFIED,
)


class PromptEngineerNode(BaseNode):
    """Prompt Engineer node - clarifies user intent through Q&A."""

    async def execute(self, inputs: dict[str, Any], context: dict[str, Any]) -> SimulationResult:
        task = inputs.get("task", "No task provided")
        return SimulationResult(
            output_values={"task": f"Clarified: {task}"},
            log_message=PROMPT_ENGINEER_LOG,
            delay_ms=100,
        )

    def validate(self) -> bool:
        return True


class PlannerNode(BaseNode):
    """Planner node - creates execution plan from clarified task.

    When requireCallCoder is true, includes files in steps to trigger CODER-FIRST validation.
    This mirrors the TypeScript simulator behavior.
    """

    async def execute(self, inputs: dict[str, Any], context: dict[str, Any]) -> SimulationResult:
        task = inputs.get("task", "No task")
        require_call_coder = self.config.get("requireCallCoder", False) if self.config else False

        # When requireCallCoder is true, include files in steps to trigger CODER-FIRST validation
        # This simulates a planner that decomposes into multi-file work units
        if require_call_coder:
            steps = [
                {"description": "Step 1", "files": ["file1.ts", "file2.ts"]},  # 2 files = violation
                {"description": "Step 2", "files": ["file3.ts"]},
                {"description": "Step 3", "files": ["file4.ts", "file5.ts", "file6.ts"]},  # 3 files = violation
            ]
        else:
            steps = ["Step 1", "Step 2", "Step 3"]

        return SimulationResult(
            output_values={"plan": {"steps": steps, "task": task}},
            log_message=PLANNER_LOG,
            delay_ms=150,
        )

    def validate(self) -> bool:
        return True


class ReasonerNode(BaseNode):
    """Reasoner node - analyzes context, produces reasoning."""

    async def execute(self, inputs: dict[str, Any], context: dict[str, Any]) -> SimulationResult:
        task = inputs.get("task", "No task")
        context_str = inputs.get("context", "")
        return SimulationResult(
            output_values={"reasoning": f"Analysis for: {task}", "context": context_str},
            log_message=REASONER_LOG,
            delay_ms=200,
        )

    def validate(self) -> bool:
        return True


class CoderNode(BaseNode):
    """Coder node - implements code changes based on plan."""

    async def execute(self, inputs: dict[str, Any], context: dict[str, Any]) -> SimulationResult:
        return SimulationResult(
            output_values={"files": [{"path": "main.py", "operation": "write", "content": "# Implementation"}]},
            log_message=CODER_LOG,
            delay_ms=300,
        )

    def validate(self) -> bool:
        return True


class VerificationNode(BaseNode):
    """Verification node - verifies implementation against plan.

    Call count is tracked per-run via context (not class variable) to ensure
    deterministic behavior across graph executions. Produces the same outputs
    as the TypeScript simulation for condition edge routing compatibility.
    """

    async def execute(self, inputs: dict[str, Any], context: dict[str, Any]) -> SimulationResult:
        # Derive the per-run call count from the execution state. LangGraph only
        # persists declared state channels, so a private key would be dropped
        # between nodes and the verification loop would never terminate.
        completed_nodes = context.get("completed_nodes", [])
        previous_verifications = sum(1 for node_id in completed_nodes if node_id == self.node.id)
        call_count = previous_verifications + 1

        vconfig = self.config or {}
        question = vconfig.get("question") or {}
        options = question.get("options") or []
        correct_option_id = vconfig.get("correctOptionId")
        threshold = vconfig.get("threshold", 0.5)
        min_confidence = vconfig.get("minConfidence", 0)

        # Select option deterministically (matching TypeScript simulation)
        correct_option = None
        if correct_option_id and options:
            correct_option = next((opt for opt in options if opt.get("id") == correct_option_id), None)

        if correct_option and len(options) > 1:
            pass_run = call_count % 2 == 0
            selected_option = correct_option if pass_run else (next((opt for opt in options if opt.get("id") != correct_option.get("id")), options[0]))
        elif options:
            selected_option = options[0]
        else:
            selected_option = None

        selected_option_id = selected_option.get("id") if selected_option else ""
        selected_answer = selected_option.get("label") if selected_option else ""
        confidence = 100 if (correct_option and selected_option_id == correct_option.get("id")) else 0
        has_score = bool(correct_option and selected_option)
        ratio = 1 if (has_score and selected_option_id == correct_option.get("id")) else 0
        passed = has_score and ratio >= threshold
        min_confidence = int(min_confidence) if isinstance(min_confidence, (int, float)) else 0

        # Pass through received input, annotated with selection
        received = inputs.get("errors") or inputs.get("context") or inputs
        annotation = {
            "selectedOptionId": selected_option_id,
            "selectedAnswer": selected_answer,
            "confidence": confidence,
        }
        if isinstance(received, dict):
            annotated_record = {**received, **annotation}
        else:
            annotated_record = {"input": received, **annotation}

        output_values: dict[str, Any] = {
            "confidence": confidence,
        }
        if selected_option:
            output_values[selected_option_id] = annotated_record

        extra_logs = [f"Verification simulated: question \"{question.get('prompt', '(none)')}\" -> option \"{selected_answer}\""]

        if not has_score:
            # No score exists - success/failure stay silent, error emitted
            error = {
                "nodeId": "",
                "message": "No correct option is configured",
                "timestamp": int(__import__("time").time() * 1000),
                "cause": "missing-correct-option",
                "details": {"selectedOptionId": selected_option_id, "confidence": confidence},
            }
            output_values["error"] = error
            output_values["always"] = error
            log_msg = VERIFICATION_FIRST_FAIL
        else:
            if passed:
                output_values["success"] = annotated_record
            else:
                output_values["failure"] = {
                    "nodeId": "",
                    "message": f"Correct-answer ratio {ratio} is below the threshold {threshold}",
                    "timestamp": int(__import__("time").time() * 1000),
                    "details": {"ratio": ratio, "threshold": threshold, "selectedOptionId": selected_option_id},
                }
            output_values["always"] = annotated_record
            log_msg = VERIFICATION_VERIFIED if passed else VERIFICATION_FIRST_FAIL

            if min_confidence > 0 and confidence < min_confidence:
                output_values["error"] = {
                    "nodeId": "",
                    "message": f"Confidence {confidence} is below the configured minimum {min_confidence}",
                    "timestamp": int(__import__("time").time() * 1000),
                    "cause": "low-confidence",
                    "confidence": confidence,
                    "minConfidence": min_confidence,
                    "details": {"selectedOptionId": selected_option_id},
                }

        return SimulationResult(
            output_values=output_values,
            log_message=log_msg,
            extra_logs=extra_logs,
            delay_ms=100,
        )

    def validate(self) -> bool:
        return True


# Registry for node classes
NODE_REGISTRY = {
    "prompt-engineer": PromptEngineerNode,
    "planner": PlannerNode,
    "reasoner": ReasonerNode,
    "coder": CoderNode,
    "verification": VerificationNode,
}


def get_node_class(node_type: str) -> type[BaseNode] | None:
    """Get node class by type."""
    return NODE_REGISTRY.get(node_type)