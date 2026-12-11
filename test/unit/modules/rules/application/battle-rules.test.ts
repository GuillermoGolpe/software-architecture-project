import { randomUUID } from 'node:crypto'
import {
  createBattleRules
} from '../../../../../src/modules/rules/application/battle-rules'
import type {
  NewScoringRule
} from '../../../../../src/modules/rules/domain/scoring-rule'
import {
  createInMemoryRulesRepository
  , type InMemoryRulesRepository
} from '../in-memory-adapters'

const CHANGE = { adminId: randomUUID(), requestId: null }
const TRANSACTION = {}

async function createRule (
  repository: InMemoryRulesRepository
  , rule: Partial<NewScoringRule> = {}
): Promise<string> {
  const result = await repository.createRule({
    category: 'Deportiva'
    , impact: 'positive'
    , magnitude: 'epic'
    , value: 1000
    , ...rule
  }, CHANGE)
  if (result.status !== 'created') {
    throw new Error('The rule was not created')
  }
  return result.rule.id
}

describe('the rules of a battle', function describeBattleRules () {
  let repository: InMemoryRulesRepository
  const battleId = randomUUID()

  beforeEach(async function createCatalog () {
    repository = createInMemoryRulesRepository()
    await repository.createCategory(
      { name: 'Deportiva', description: 'deportes' }, CHANGE)
  })

  it('takes rules in force, and keeps them as the battle rules'
    , async function takes () {
      const epic = await createRule(repository)
      const minor = await createRule(repository, { magnitude: 'minor' })
      const battleRules = createBattleRules(repository)

      expect(await battleRules.take(battleId, [epic, minor.toUpperCase()]
        , TRANSACTION)).toEqual({ status: 'taken' })
      expect((await battleRules.rulesOf(battleId, null)).map(({ id }) => id))
        .toEqual([epic, minor])
    })

  it('refuses rules that are off, unknown or not a UUID'
    , async function refusesUnavailable () {
      const off = await createRule(repository)
      await repository.switchOffRule(off, CHANGE)
      const unknown = randomUUID()

      expect(await createBattleRules(repository).take(battleId
        , [off, unknown, 'not-a-uuid'], TRANSACTION))
        .toEqual({ status: 'unavailable'
          , ruleIds: [off, unknown, 'not-a-uuid'] })
      expect(repository.uses).toEqual([])
    })

  it('refuses two rules with the same combination, or one rule twice'
    , async function refusesRepeated () {
      const first = await createRule(repository)
      const second = await createRule(repository, { value: 2000 })
      const battleRules = createBattleRules(repository)

      expect(await battleRules.take(battleId, [first, second], TRANSACTION))
        .toEqual({ status: 'repeated-combination' })
      expect(await battleRules.take(battleId, [first, first], TRANSACTION))
        .toEqual({ status: 'repeated-combination' })
      expect(repository.uses).toEqual([])
    })

  it('lets a rule be switched off only after the battle releases it'
    , async function releases () {
      const rule = await createRule(repository)
      const battleRules = createBattleRules(repository)
      await battleRules.take(battleId, [rule], TRANSACTION)

      expect(await repository.switchOffRule(rule, CHANGE))
        .toEqual({ status: 'in-use' })
      await battleRules.release(battleId, TRANSACTION)
      expect((await repository.switchOffRule(rule, CHANGE)).status)
        .toBe('switched-off')
      expect(await battleRules.rulesOf(battleId, null)).toHaveLength(1)
    })
})
