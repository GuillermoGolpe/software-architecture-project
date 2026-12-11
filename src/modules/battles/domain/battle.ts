import { z } from 'zod'
import { DATE, ID, INTEGER } from '../../../platform/schemas'

export type Status = 'CREATED' | 'IN_PROGRESS' | 'FINISHED' | 'CANCELLED'

// The Organizer moves a battle between these states (ADR-0008). FINISHED and
// CANCELLED are final.
export const TRANSITIONS = {
  start: { from: ['CREATED'], to: 'IN_PROGRESS' }
  , finish: { from: ['IN_PROGRESS'], to: 'FINISHED' }
  , cancel: { from: ['CREATED', 'IN_PROGRESS'], to: 'CANCELLED' }
} as const satisfies Record<string, { from: readonly Status[], to: Status }>

export type Transition = keyof typeof TRANSITIONS

// "Competidores (2 o mas)" (criteria.md).
const MIN_PARTICIPANTS = 2

export interface NewBattle {
  modality: string
  startsAt: Date
  durationMinutes: number
  participantIds: string[]
  ruleIds: string[]
}

export interface Battle extends NewBattle {
  id: string
  status: Status
}

// Whether a Farmer can roll in a battle right now (F5, F6).
export type BattleAccess =
  | 'open'
  | 'battle-not-found'
  | 'battle-not-active'
  | 'not-a-participant'

// What the database answers about a battle and a Farmer. A battle accepts
// rolls only while in progress and inside its window, even if the Organizer
// has not finished it yet (F5, ADR-0008).
export interface BattleActivity {
  active: boolean
  participates: boolean
}

export function toBattleAccess (activity: BattleActivity | null): BattleAccess {
  if (activity === null) {
    return 'battle-not-found'
  }
  if (!activity.active) {
    return 'battle-not-active'
  }
  return activity.participates ? 'open' : 'not-a-participant'
}

export function endsAt (battle: Pick<Battle, 'startsAt' | 'durationMinutes'>
): Date {
  const MS_PER_MINUTE = 60_000
  return new Date(battle.startsAt.getTime()
    + battle.durationMinutes * MS_PER_MINUTE)
}

function isUnique (values: string[]): boolean {
  return new Set(values).size === values.length
}

// Participants and rules cannot repeat. The rules are any text: the rules
// module says which ones exist, in lower case (ADR-0010).
const NEW_BATTLE = z.object({
  modality: z.string().trim().min(1)
  , startsAt: DATE
  , durationMinutes: INTEGER.min(1)
  , participantIds: z.array(ID).min(MIN_PARTICIPANTS).refine(isUnique)
  , ruleIds: z.array(z.string().trim().min(1).toLowerCase()).min(1)
    .refine(isUnique)
})

// The battle a request describes, or null when something is missing or
// wrong.
export function readNewBattle (body: unknown): NewBattle | null {
  return NEW_BATTLE.safeParse(body).data ?? null
}
