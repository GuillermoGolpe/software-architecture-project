import { randomUUID } from 'node:crypto'
import { QueryTypes, type Sequelize, type Transaction } from 'sequelize'
import {
  createPostgresRulesRepository
} from '../../../../src/modules/rules/adapters/persistence/postgres-rules'
import {
  createBattleRules
} from '../../../../src/modules/rules/application/battle-rules'
import type {
  RulesRepository
} from '../../../../src/modules/rules/application/ports'
import { createTestDatabase } from '../../test-database'

// Each test uses its own category, so the shared test database needs no
// cleaning (ADR-0002).
describe('categories and scoring rules in Postgres', function describeRules () {
  let database: Sequelize
  let repository: RulesRepository

  beforeAll(function connect () {
    database = createTestDatabase()
    repository = createPostgresRulesRepository(database)
  })

  afterAll(async function disconnect () {
    await database.close()
  })

  function change (): { adminId: string, requestId: string } {
    return { adminId: randomUUID(), requestId: randomUUID() }
  }

  async function createCategory (): Promise<{ id: string, name: string }> {
    const result = await repository.createCategory(
      { name: `Category ${randomUUID()}`, description: 'for a test' }
      , change())
    if (result.status !== 'created') {
      throw new Error('The category was not created')
    }
    return result.category
  }

  async function createRule (category: string): Promise<string> {
    const result = await repository.createRule({
      category
      , impact: 'positive'
      , magnitude: 'epic'
      , value: 1000
    }, change())
    if (result.status !== 'created') {
      throw new Error('The rule was not created')
    }
    return result.rule.id
  }

  async function actionsOn (entityId: string): Promise<string[]> {
    const rows = await database.query<{ action: string }>(`SELECT action
      FROM operations WHERE entity_id = $1 ORDER BY id`
    , { bind: [entityId], type: QueryTypes.SELECT })
    return rows.map(({ action }) => action)
  }

  it('records who created, switched off and deleted (R6)'
    , async function records () {
      const category = await createCategory()
      const ruleId = await createRule(category.name)
      const admin = change()

      await repository.switchOffRule(ruleId, admin)
      await repository.switchOffRule(ruleId, admin)
      expect(await repository.deleteCategory(category.id, admin))
        .toBe('deleted')

      expect(await actionsOn(ruleId))
        .toEqual(['SCORING_RULE_CREATED', 'SCORING_RULE_SWITCHED_OFF'])
      expect(await actionsOn(category.id))
        .toEqual(['CATEGORY_CREATED', 'CATEGORY_DELETED'])
    })

  it('keeps the category name in the rule after deleting the category'
    , async function keepsName () {
      const category = await createCategory()
      const ruleId = await createRule(category.name.toUpperCase())
      await repository.switchOffRule(ruleId, change())
      await repository.deleteCategory(category.id, change())

      const [rule] = (await repository.listRules(false))
        .filter(({ id }) => id === ruleId)
      expect(rule.category).toBe(category.name)
    })

  describe('the history triggers (ADR-0002, ADR-0010)'
    , function describeTriggers () {
      async function expectRejected (sql: string, bind: unknown[])
        : Promise<void> {
        await expect(database.query(sql, { bind })).rejects
          .toThrow('append-only')
      }

      it('reject changing, reactivating or deleting a rule'
        , async function rejectsRuleChanges () {
          const ruleId = await createRule((await createCategory()).name)
          await expectRejected(
            'UPDATE scoring_rules SET value = 1 WHERE id = $1', [ruleId])
          await expectRejected(`UPDATE scoring_rules
            SET in_force = false, value = 1 WHERE id = $1`, [ruleId])
          await repository.switchOffRule(ruleId, change())
          await expectRejected(
            'UPDATE scoring_rules SET in_force = true WHERE id = $1', [ruleId])
          await expectRejected('DELETE FROM scoring_rules WHERE id = $1'
            , [ruleId])
          await expectRejected('TRUNCATE scoring_rules CASCADE', [])
        })

      it('reject changing a use other than releasing it, once'
        , async function rejectsUseChanges () {
          const ruleId = await createRule((await createCategory()).name)
          const battleId = randomUUID()
          await database.transaction(async function take (transaction) {
            await repository.insertUses(battleId, [ruleId], transaction)
          })
          await expectRejected(`UPDATE scoring_rule_uses
            SET battle_id = gen_random_uuid() WHERE battle_id = $1`
          , [battleId])
          await database.transaction(async function release (transaction) {
            await repository.releaseRules(battleId, transaction)
          })
          await expectRejected(`UPDATE scoring_rule_uses
            SET released_at = now() WHERE battle_id = $1`, [battleId])
          await expectRejected(
            'DELETE FROM scoring_rule_uses WHERE battle_id = $1', [battleId])
          await expectRejected('TRUNCATE scoring_rule_uses', [])
        })
    })

  it('switches off a rule once its battle releases it, and the battle '
    + 'keeps it', async function releases () {
    const ruleId = await createRule((await createCategory()).name)
    const battleRules = createBattleRules(repository)
    const battleId = randomUUID()
    await database.transaction(async function take (transaction) {
      await battleRules.take(battleId, [ruleId], transaction)
    })
    expect(await repository.switchOffRule(ruleId, change()))
      .toEqual({ status: 'in-use' })

    await database.transaction(async function release (transaction) {
      await battleRules.release(battleId, transaction)
    })

    expect((await repository.switchOffRule(ruleId, change())).status)
      .toBe('switched-off')
    expect(await battleRules.rulesOf(battleId, null)).toEqual([
      expect.objectContaining({ id: ruleId, inForce: false })
    ])
  })

  it.each([
    ['positive', 1_000_000, 1_000_001]
    , ['negative', -1_000_000, -1_000_001]
  ] as const)('takes a %s rule value up to the cap, and rejects one over it '
    + 'in the database', async function capsValue (impact, cap, over) {
    const category = (await createCategory()).name
    const createWithValue = async (value: number): Promise<unknown> =>
      await repository.createRule({ category, impact, magnitude: 'epic'
        , value }, change())

    expect(await createWithValue(cap)).toMatchObject({ status: 'created' })
    await expect(createWithValue(over)).rejects
      .toThrow('scoring_rules_value_cap')
  })

  it('stops two rules with the same combination in one battle'
    , async function stopsRepeated () {
      const category = (await createCategory()).name
      const first = await createRule(category)
      const second = await createRule(category)

      await expect(database.transaction(async function take (transaction) {
        await repository.insertUses(randomUUID(), [first, second]
          , transaction)
      })).rejects.toThrow()
    })

  describe('concurrency (ADR-0010)', function describeConcurrency () {
    interface Signal {
      promise: Promise<void>
      resolve: () => void
    }

    function createSignal (): Signal {
      let resolve: () => void = function notReady () {}
      const promise = new Promise<void>(function wait (done) {
        resolve = done
      })
      return {
        promise
        , resolve: function signal () {
          resolve()
        }
      }
    }

    // Runs work in a transaction that stays open until the returned function
    // is called, so another transaction can run against its locks.
    async function holdTransaction (
      work: (transaction: Transaction) => Promise<void>
    ): Promise<() => Promise<void>> {
      const finished = createSignal()
      const ready = createSignal()
      const done = database.transaction(async function hold (transaction) {
        await work(transaction)
        ready.resolve()
        await finished.promise
      })
      await ready.promise
      return async function commit () {
        finished.resolve()
        await done
      }
    }

    it('does not switch off a rule that a battle takes meanwhile'
      , async function takeFirst () {
        const ruleId = await createRule((await createCategory()).name)
        const battleRules = createBattleRules(repository)
        const commit = await holdTransaction(async function take (tx) {
          expect(await battleRules.take(randomUUID(), [ruleId], tx))
            .toEqual({ status: 'taken' })
        })

        const switchOff = repository.switchOffRule(ruleId, change())
        await commit()

        expect(await switchOff).toEqual({ status: 'in-use' })
      })

    it('does not let a battle take a rule switched off meanwhile'
      , async function switchOffFirst () {
        const ruleId = await createRule((await createCategory()).name)
        const commit = await holdTransaction(async function switchOff (tx) {
          await database.query(
            'SELECT 1 FROM scoring_rules WHERE id = $1 FOR UPDATE'
            , { bind: [ruleId], transaction: tx })
          await database.query(
            'UPDATE scoring_rules SET in_force = false WHERE id = $1'
            , { bind: [ruleId], transaction: tx })
        })

        const take = database.transaction(async function take (transaction) {
          return await createBattleRules(repository).take(randomUUID()
            , [ruleId], transaction)
        })
        await commit()

        expect(await take).toEqual({ status: 'unavailable', ruleIds: [ruleId] })
      })

    it('does not delete a category that gets a rule meanwhile'
      , async function ruleFirst () {
        const category = await createCategory()
        const commit = await holdTransaction(async function create (tx) {
          await database.query(
            'SELECT 1 FROM categories WHERE id = $1 FOR SHARE'
            , { bind: [category.id], transaction: tx })
          await database.query(`INSERT INTO scoring_rules
            (category, impact, magnitude, value)
            VALUES ($1, 'positive', 'minor', 10)`
          , { bind: [category.name], transaction: tx })
        })

        const deletion = repository.deleteCategory(category.id, change())
        await commit()

        expect(await deletion).toBe('in-use')
      })
  })
})
