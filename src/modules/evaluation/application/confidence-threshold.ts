import type { EvaluationStore, ThresholdChange } from './ports'

// The minimum that sends a roll to review (F7). The worker reads the one in
// force when it evaluates, so a change only affects the rolls still waiting
// (ADR-0006).
export interface ConfidenceThreshold {
  find: () => Promise<number>
  // Returns the minimum in force after the change.
  change: (change: ThresholdChange) => Promise<number>
}

export function createConfidenceThreshold (
  store: EvaluationStore
): ConfidenceThreshold {
  return {
    find: store.findConfidenceThreshold
    , change: async function change (thresholdChange) {
      await store.changeConfidenceThreshold(thresholdChange)
      return thresholdChange.value
    }
  }
}
