import PromptEngineerNode from './PromptEngineerNode.tsx';
import PlannerNode from './PlannerNode.tsx';
import ReasonerNode from './ReasonerNode.tsx';
import CoderNode from './CoderNode.tsx';
import VerificationNode from './VerificationNode.tsx';
import SemifNode from './SemifNode.tsx';
import FileGetterNode from './FileGetterNode.tsx';
import UserInteractionNode from './UserInteractionNode.tsx';
import ManipulateNode from './ManipulateNode.tsx';
import BuildRunNode from './BuildRunNode.tsx';
import TaskPlannerNode from './TaskPlannerNode.tsx';
import SubagentSpawnerNode from './SubagentSpawnerNode.tsx';
import SkillLoaderNode from './SkillLoaderNode.tsx';
import MemoryManagerNode from './MemoryManagerNode.tsx';
import ContextManagerNode from './ContextManagerNode.tsx';
import HumanInTheLoopNode from './HumanInTheLoopNode.tsx';
import TextInputNode from './TextInputNode.tsx';
import AppendNode from './AppendNode.tsx';
import FanoutNode from './FanoutNode.tsx';
import ConversionNode from './ConversionNode.tsx';

export { BaseNode, createNodeComponent } from './BaseNode.tsx';
export {
  PromptEngineerNode,
  PlannerNode,
  ReasonerNode,
  CoderNode,
  VerificationNode,
  SemifNode,
  FileGetterNode,
  UserInteractionNode,
  ManipulateNode,
  BuildRunNode,
  TaskPlannerNode,
  SubagentSpawnerNode,
  SkillLoaderNode,
  MemoryManagerNode,
  ContextManagerNode,
  HumanInTheLoopNode,
  TextInputNode,
  AppendNode,
  FanoutNode,
  ConversionNode,
};

// Node type registry for React Flow
export const nodeTypes = {
  'prompt-engineer': PromptEngineerNode,
  planner: PlannerNode,
  reasoner: ReasonerNode,
  coder: CoderNode,
  verification: VerificationNode,
  semif: SemifNode,
  'file-getter': FileGetterNode,
  'user-interaction': UserInteractionNode,
  manipulate: ManipulateNode,
  'build-run': BuildRunNode,
  'task-planner': TaskPlannerNode,
  'subagent-spawner': SubagentSpawnerNode,
  'skill-loader': SkillLoaderNode,
  'memory-manager': MemoryManagerNode,
  'context-manager': ContextManagerNode,
  'human-in-the-loop': HumanInTheLoopNode,
  'text-input': TextInputNode,
  'text-append': AppendNode,
  'array-fanout': FanoutNode,
  'string-to-object': ConversionNode,
  'object-to-string': ConversionNode,
  'object-to-array': ConversionNode,
};
