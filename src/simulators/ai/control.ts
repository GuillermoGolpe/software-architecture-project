import type * as shared from '../shared/control'

// How the simulator answers evaluations (R3, R8). There is no duplicate mode:
// the AI answers in the same call (AGENTS.md).
export const MODES = ['success', 'reject', 'delay', 'down'
  , 'low-confidence'] as const

export type Mode = typeof MODES[number]

export type Behavior = shared.Behavior<Mode>

export type Control = shared.Control<Mode>
