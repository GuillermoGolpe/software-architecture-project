import type { Database } from '../../../../platform/database/connection'
import { createCategoryList } from '../../../rules/index'
import type { CategoryCatalog } from '../../application/ports'

// The categories belong to rules, which the Admin manages (F8, ADR-0006,
// ADR-0010). The AI and the moderation read every existing one, with the
// description the AI reads in the rubric.
export function createRulesCategories (database: Database): CategoryCatalog {
  const listCategories = createCategoryList(database)
  return {
    list: async function list () {
      const categories = await listCategories()
      return categories.map(({ name, description }) => ({ name, description }))
    }
  }
}
