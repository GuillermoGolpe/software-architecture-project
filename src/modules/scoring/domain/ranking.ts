import type { BattleScore, FarmerScore } from './aura-event'

// A score of a ranking, with its place.
export type Ranked<T extends BattleScore | FarmerScore> = T & {
  position: number
}

// Numbers a ranking (F12). The scores come highest first, as the reads of
// scoring return them, so one pass is enough. Tied Farmers share the place
// and the next one skips it (1, 1, 3), as the tie of F11 sees them. The
// battle and the global ranking use this same rule (criteria.md).
export function rankingOf<T extends BattleScore | FarmerScore> (
  scores: T[]
): Array<Ranked<T>> {
  const ranked: Array<Ranked<T>> = []
  for (const [index, score] of scores.entries()) {
    const previous = index > 0 ? ranked[index - 1] : null
    const position = previous !== null && previous.score === score.score
      ? previous.position
      : index + 1
    ranked.push({ ...score, position })
  }
  return ranked
}
