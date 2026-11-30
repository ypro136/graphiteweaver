import type { DecisionModel, DecisionQuery, DecisionResult } from '@graphiteweaver/shared';

/**
 * Inert Phase 2 seam (FR-070). A local SemIf/Jev-style choice model would be
 * plugged in here; Phase 1 wires nothing and always rejects the call so a
 * deterministic simulator can never silently depend on a model.
 */
export class SemIfDecisionModelStub implements DecisionModel {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async decide(_query: DecisionQuery): Promise<DecisionResult> {
    throw new Error(
      'SemIf/Jev decision model is not wired in Phase 1; use the deterministic verification simulator'
    );
  }
}

export const decisionModelStub: DecisionModel = new SemIfDecisionModelStub();
