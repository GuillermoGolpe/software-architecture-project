import { randomUUID } from 'node:crypto'
import type { Sequelize } from 'sequelize'
import {
  createRulesCategories
} from '../../../../src/modules/evaluation/adapters/categories/rules'
import { createTestDatabase } from '../../test-database'

// The AI and the moderation read the categories of rules (ADR-0006).
describe('the categories of rules', function describeRulesCategories () {
  let database: Sequelize

  beforeAll(function connect () {
    database = createTestDatabase()
  })

  afterAll(async function disconnect () {
    await database.close()
  })

  it('lists every category with its name and its description only'
    , async function listsCategories () {
      const name = `Category ${randomUUID()}`
      await database.query(`
        INSERT INTO categories (name, description) VALUES ($1, 'for the AI')`
      , { bind: [name] })

      const categories = await createRulesCategories(database).list()

      expect(categories).toContainEqual({ name, description: 'for the AI' })
      for (const category of categories) {
        expect(Object.keys(category)).toEqual(['name', 'description'])
      }
    })
})
