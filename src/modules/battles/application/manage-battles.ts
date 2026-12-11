import { parseId } from '../../../platform/schemas'
import {
  type Battle
  , readNewBattle
  , type Transition
} from '../domain/battle'
import type { BattleRepository, Change } from './ports'

export type BattleFailure =
  | 'INVALID_BATTLE'
  | 'UNKNOWN_RULES'
  | 'REPEATED_RULE_COMBINATION'
  | 'FARMERS_NOT_ENABLED'
  | 'BATTLE_NOT_FOUND'
  | 'INVALID_TRANSITION'
  | 'OUTSIDE_ACTIVE_WINDOW'

export class BattleError extends Error {
  readonly reason: BattleFailure
  // The rules or the farmers that made the request fail.
  readonly ids: string[]

  constructor (reason: BattleFailure, ids: string[] = []) {
    super(`Battle operation failed: ${reason}`)
    this.name = 'BattleError'
    this.reason = reason
    this.ids = ids
  }
}

export type CreateBattle = (
  // The body of the request, checked here.
  body: unknown
  , change: Change
) => Promise<Battle>

export type ChangeBattleStatus = (
  battleId: string
  , transition: Transition
  , change: Change
) => Promise<Battle>

export function createCreateBattle (
  battles: BattleRepository
): CreateBattle {
  return async function createBattle (body, change) {
    const battle = readNewBattle(body)
    if (battle === null) {
      throw new BattleError('INVALID_BATTLE')
    }
    const creation = await battles.create(battle, change)
    switch (creation.status) {
      case 'created':
        return creation.battle
      case 'farmers-not-enabled':
        throw new BattleError('FARMERS_NOT_ENABLED', creation.farmerIds)
      case 'rules-unavailable':
        throw new BattleError('UNKNOWN_RULES', creation.ruleIds)
      case 'repeated-rule-combination':
        throw new BattleError('REPEATED_RULE_COMBINATION')
    }
  }
}

const TRANSITION_FAILURES = {
  'not-found': 'BATTLE_NOT_FOUND'
  , 'invalid-transition': 'INVALID_TRANSITION'
  , 'outside-window': 'OUTSIDE_ACTIVE_WINDOW'
} as const

export function createChangeBattleStatus (
  battles: BattleRepository
): ChangeBattleStatus {
  return async function changeBattleStatus (id, transition, change) {
    const battleId = parseId(id)
    if (battleId === null) {
      throw new BattleError('BATTLE_NOT_FOUND')
    }
    const result = await battles.transition(battleId, transition, change)
    if (result.status !== 'changed') {
      throw new BattleError(TRANSITION_FAILURES[result.status])
    }
    return result.battle
  }
}
