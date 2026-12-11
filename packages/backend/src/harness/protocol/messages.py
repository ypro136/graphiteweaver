"""Protocol message definitions for Harness NDJSON protocol."""

import uuid
from datetime import datetime
from enum import Enum
from typing import Any

from pydantic import BaseModel, Field


class ProtocolMessageType(str, Enum):
    """All protocol message types."""
    # Requests
    GRAPH_EXECUTE = "graph:execute"
    GRAPH_PAUSE = "graph:pause"
    GRAPH_RESUME = "graph:resume"
    GRAPH_STOP = "graph:stop"
    GRAPH_STEP = "graph:step"
    GRAPH_VALIDATE = "graph:validate"
    GRAPH_SAVE = "graph:save"
    GRAPH_LOAD = "graph:load"
    NODE_RETRY = "node:retry"
    NODE_APPROVE = "node:approve"
    NODE_DENY = "node:deny"
    NODE_MODIFY = "node:modify"
    CONFIG_GET = "config:get"
    CONFIG_SET = "config:set"
    CONFIG_VALIDATE = "config:validate"
    CONFIG_UNSET = "config:unset"
    PROJECT_CREATE = "project:create"
    PROJECT_LIST = "project:list"
    PROJECT_OPEN = "project:open"
    PROJECT_CLOSE = "project:close"
    PROJECT_GRAPH = "project:graph"
    PROJECT_DELETE = "project:delete"
    SKILL_DISCOVER = "skill:discover"
    SKILL_LOAD = "skill:load"
    CHECKPOINT_LIST = "checkpoint:list"
    CHECKPOINT_SHOW = "checkpoint:show"
    CHECKPOINT_RESTORE = "checkpoint:restore"
    CHECKPOINT_DELETE = "checkpoint:delete"
    CHECKPOINT_PRUNE = "checkpoint:prune"
    LOG_SUBSCRIBE = "log:subscribe"
    LOG_UNSUBSCRIBE = "log:unsubscribe"
    HEALTH_CHECK = "health:check"
    # Responses/Events
    GRAPH_STARTED = "graph:started"
    GRAPH_COMPLETED = "graph:completed"
    GRAPH_FAILED = "graph:failed"
    GRAPH_PAUSED = "graph:paused"
    GRAPH_ACK = "graph:ack"
    GRAPH_SAVED = "graph:saved"
    GRAPH_LOADED = "graph:loaded"
    NODE_STARTED = "node:started"
    NODE_COMPLETED = "node:completed"
    NODE_FAILED = "node:failed"
    NODE_WAITING_APPROVAL = "node:waiting_approval"
    NODE_RETRYING = "node:retrying"
    EXECUTION_LOG = "execution:log"
    EXECUTION_CHECKPOINT = "execution:checkpoint"
    EXECUTION_VARIABLES = "execution:variables"
    CONFIG_CURRENT = "config:current"
    PROJECT_CURRENT = "project:current"
    PROJECT_LIST_RESULT = "project:list_result"
    PROJECT_DELETED = "project:deleted"
    SKILL_DISCOVERED = "skill:discovered"
    SKILL_LOADED = "skill:loaded"
    CHECKPOINT_LIST_RESULT = "checkpoint:list_result"
    CHECKPOINT_SHOW_RESULT = "checkpoint:show_result"
    HEALTH_STATUS = "health:status"
    ERROR = "error"


class ProtocolError(BaseModel):
    """Protocol error structure."""
    code: str
    message: str
    details: dict[str, Any] | None = None
    recoverable: bool = True


class ProtocolMessage(BaseModel):
    """Base protocol message."""
    protocolVersion: int = 1
    type: ProtocolMessageType
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    timestamp: int = Field(default_factory=lambda: int(datetime.now().timestamp() * 1000))
    payload: Any = {}
    error: ProtocolError | None = None
    # Echo of the originating request id, used for request/response correlation.
    requestId: str | None = None


# Request payloads
class GraphExecutePayload(BaseModel):
    graphId: str
    projectRoot: str
    initialVariables: dict[str, Any] | None = None
    resumeFromCheckpoint: str | None = None
    configOverrides: dict[str, Any] | None = None


class NodeApprovePayload(BaseModel):
    nodeId: str
    runId: str
    modifiedConfig: dict[str, Any] | None = None
    modifiedInputValues: dict[str, Any] | None = None


class NodeDenyPayload(BaseModel):
    nodeId: str
    runId: str
    reason: str


class NodeModifyPayload(BaseModel):
    nodeId: str
    runId: str
    modifiedConfig: dict[str, Any]
    modifiedInputValues: dict[str, Any] | None = None


# Response payloads
class GraphStartedPayload(BaseModel):
    runId: str
    graphId: str
    entryNodes: list[str]
    estimatedDuration: int | None = None


class GraphCompletedPayload(BaseModel):
    runId: str
    graphId: str
    finalVariables: dict[str, Any]
    executionLog: list["ExecutionLogEntry"]
    durationMs: int
    finalCheckpointId: str | None = None


class GraphAckPayload(BaseModel):
    runId: str
    action: str
    status: str | None = None


class GraphPausedPayload(BaseModel):
    runId: str


class GraphSavedPayload(BaseModel):
    success: bool
    path: str
    graphId: str


class GraphValidatePayload(BaseModel):
    valid: bool
    errors: list[dict[str, str]] = []
    warnings: list[dict[str, str]] = []


class ExecutionVariablesPayload(BaseModel):
    runId: str
    variables: dict[str, Any]


class GraphFailedPayload(BaseModel):
    runId: str
    graphId: str
    error: ProtocolError
    failedNodeId: str
    executionLog: list["ExecutionLogEntry"]
    durationMs: int
    lastCheckpointId: str | None = None


class NodeStartedPayload(BaseModel):
    runId: str
    nodeId: str
    nodeType: str
    inputValues: dict[str, Any]
    config: dict[str, Any]


class NodeCompletedPayload(BaseModel):
    runId: str
    nodeId: str
    outputValues: dict[str, Any]
    executionLogEntry: "ExecutionLogEntry"
    durationMs: int
    checkpointId: str | None = None


class NodeFailedPayload(BaseModel):
    runId: str
    nodeId: str
    error: ProtocolError
    retryable: bool
    retryAfterMs: int | None = None
    partialOutput: dict[str, Any] | None = None


class NodeWaitingApprovalPayload(BaseModel):
    runId: str
    nodeId: str
    operation: str
    details: dict[str, Any]
    timeoutMs: int
    timeoutAction: str
    approvalFallback: str | None = None  # "retry", "skip", "fail" (FR-009, FR-016)


class NodeRetryingPayload(BaseModel):
    runId: str
    nodeId: str
    attempt: int
    maxAttempts: int
    previousError: dict[str, Any] | None = None


class ExecutionLogEntry(BaseModel):
    timestamp: int
    nodeId: str
    nodeType: str
    message: str
    level: str  # debug, info, warn, error
    metadata: dict[str, Any] | None = None


class CheckpointInfo(BaseModel):
    id: str
    graphId: str
    runId: str
    nodeId: str
    createdAt: int
    metadata: dict[str, Any] | None = None
    sizeBytes: int


class ProjectInfo(BaseModel):
    name: str
    path: str
    graphId: str | None = None
    lastOpened: int
    hasGraph: bool
    hasConfig: bool


class DiscoveredSkill(BaseModel):
    name: str
    path: str
    scope: str  # Combined: "builtin", "global", "project", "claude-global", "claude-project", "opencode-global", "opencode-project"
    frontmatter: dict[str, Any]
    hasContent: bool


class HealthStatusPayload(BaseModel):
    status: str
    backendVersion: str
    langGraphVersion: str
    pythonVersion: str
    uptimeSeconds: int
    activeRuns: int
    memoryUsageMb: float
    databaseStatus: str
    checkpointStore: str


class ConfigCurrentPayload(BaseModel):
    config: dict[str, Any]
    sources: dict[str, Any]


# Union types for all message types
AnyPayload = (
    GraphExecutePayload
    | GraphStartedPayload
    | GraphCompletedPayload
    | GraphFailedPayload
    | NodeStartedPayload
    | NodeCompletedPayload
    | NodeFailedPayload
    | NodeApprovePayload
    | NodeDenyPayload
    | NodeModifyPayload
    | ExecutionLogEntry
    | CheckpointInfo
    | ProjectInfo
    | DiscoveredSkill
    | HealthStatusPayload
    | ConfigCurrentPayload
    | dict[str, Any]
)

# Update forward references
ExecutionLogEntry.model_rebuild()
GraphCompletedPayload.model_rebuild()
GraphFailedPayload.model_rebuild()
NodeCompletedPayload.model_rebuild()


def create_message(
    type: ProtocolMessageType,
    payload: Any,
    message_id: str | None = None
) -> ProtocolMessage:
    """Create a protocol message."""
    return ProtocolMessage(
        type=type,
        id=message_id or str(uuid.uuid4()),
        timestamp=int(datetime.now().timestamp() * 1000),
        payload=payload if isinstance(payload, dict) else payload.model_dump() if hasattr(payload, 'model_dump') else payload,
    )


def create_error_message(code: str, message: str, recoverable: bool = True) -> ProtocolMessage:
    """Create an error protocol message with secrets scrubbed."""
    from ..utils.secrets import scrub_secrets

    safe_message = scrub_secrets(message)
    return ProtocolMessage(
        type=ProtocolMessageType.ERROR,
        id=str(uuid.uuid4()),
        timestamp=int(datetime.now().timestamp() * 1000),
        payload={},
        error=ProtocolError(
            code=code,
            message=safe_message if isinstance(safe_message, str) else str(safe_message),
            recoverable=recoverable,
        ),
    )