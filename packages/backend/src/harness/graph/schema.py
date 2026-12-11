"""Pydantic models for Harness graph definitions."""

from enum import Enum
from typing import Any, Literal

from pydantic import BaseModel, Field


class NodeType(str, Enum):
    PROMPT_ENGINEER = "prompt-engineer"
    PLANNER = "planner"
    REASONER = "reasoner"
    CODER = "coder"
    VERIFICATION = "verification"
    SEMIF = "semif"
    FILE_GETTER = "file-getter"
    USER_INTERACTION = "user-interaction"
    MANIPULATE = "manipulate"
    BUILD_RUN = "build-run"
    TASK_PLANNER = "task-planner"
    SUBAGENT_SPAWNER = "subagent-spawner"
    SKILL_LOADER = "skill-loader"
    MEMORY_MANAGER = "memory-manager"
    CONTEXT_MANAGER = "context-manager"
    HUMAN_IN_THE_LOOP = "human-in-the-loop"
    # Additive node types (002 continuation).
    TEXT_INPUT = "text-input"
    TEXT_APPEND = "text-append"
    ARRAY_FANOUT = "array-fanout"
    # Retained converters (some disabled in the palette, accepted for legacy
    # graphs so loading/saving an older graph does not fail validation).
    STRING_TO_NUMBER = "string-to-number"
    NUMBER_TO_STRING = "number-to-string"
    STRING_TO_OBJECT = "string-to-object"
    OBJECT_TO_STRING = "object-to-string"
    OBJECT_TO_ARRAY = "object-to-array"
    ARRAY_TO_OBJECT = "array-to-object"


class NodeStatus(str, Enum):
    IDLE = "idle"
    QUEUED = "queued"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"
    WAITING_APPROVAL = "waiting_approval"
    RETRYING = "retrying"
    SKIPPED = "skipped"


class EdgeCondition(str, Enum):
    SUCCESS = "success"
    FAILURE = "failure"
    RETRY = "retry"
    ALWAYS = "always"


class Viewport(BaseModel):
    x: float = 0
    y: float = 0
    zoom: float = 1.0


class NodePosition(BaseModel):
    x: float
    y: float


class GraphNode(BaseModel):
    id: str
    type: NodeType
    position: NodePosition
    config: dict[str, Any] = {}
    inputValues: dict[str, Any] | None = None
    outputValues: dict[str, Any] | None = None
    status: NodeStatus = NodeStatus.IDLE
    error: str | None = None
    startedAt: int | None = None
    completedAt: int | None = None
    subgraphId: str | None = None
    dependsOn: list[str] = []
    label: str | None = None
    disabled: bool = False
    fanoutGroup: str | None = None
    dynamicPorts: dict[str, Any] | None = None


class GraphEdge(BaseModel):
    id: str
    source: str
    target: str
    sourceHandle: str | None = None
    targetHandle: str | None = None
    condition: EdgeCondition = EdgeCondition.ALWAYS
    label: str | None = None
    type: str = "smoothstep"
    animated: bool = False
    hidden: bool = False
    dataType: str | None = None
    loop: bool = False
    loopBreaker: dict[str, Any] | None = None
    contextMode: Literal['full', 'lastMessage', 'none', 'custom'] = 'full'
    contextKeys: list[str] = Field(default_factory=list)
    includeLastMessage: bool = False


class GraphMetadata(BaseModel):
    author: str | None = None
    tags: list[str] = []
    entryPoints: list[str] = []
    globalConfig: dict[str, Any] = {}
    versionHistory: list[dict[str, Any]] = []


class GraphDefinition(BaseModel):
    id: str
    name: str
    description: str | None = None
    version: int = 1
    nodes: list[GraphNode] = []
    edges: list[GraphEdge] = []
    viewport: Viewport | None = None
    metadata: GraphMetadata | None = None
    createdAt: int = 0
    updatedAt: int = 0
    versionHistory: list[dict[str, Any]] = []