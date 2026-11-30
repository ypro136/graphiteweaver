/**
 * Phase 2 decision-model contract (FR-070).
 *
 * SemIf (formerly OpenJev) is the open-model equivalent of TypeSafe's Jev: a
 * local choice model rather than a generative LLM. It takes state/context plus
 * a question and 2-16 labeled options and returns the selected option, a
 * probability per option, and a confidence value.
 *
 * Nothing in Phase 1 calls a model. The interface and the inert adapter exist
 * so the deterministic simulator can be replaced behind the same contract.
 */
export interface DecisionOption {
  id: string;
  label: string;
}

export interface DecisionQuery {
  /** State/context gathered by the graph and forwarded to the model. */
  state: string;
  /** The question or criterion text. */
  question: string;
  /** Ordered options; SemIf/Jev-style choice queries support 2-16. */
  options: DecisionOption[];
}

export interface DecisionResult {
  /** Id of the single selected option. */
  selectedOptionId: string;
  /** Probability per option id, normalized 0-1. */
  probabilities: Record<string, number>;
  /** Normalized confidence, 0-1. The node exposes it as 0-100 percent. */
  confidence: number;
}

export interface DecisionModel {
  decide(query: DecisionQuery): Promise<DecisionResult>;
}
