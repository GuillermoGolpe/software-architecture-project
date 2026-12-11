import type { Sequelize } from 'sequelize'
import { DEMO_SKILL_IDS } from './demo-ids'

// The examples of the letter as Skills of the store (ADR-0011). Anti-Cringe
// is not consumable, so the demo shows that it is bought only once.
const DEMO_SKILLS = [
  [DEMO_SKILL_IDS.doubleAura, 'Double Aura'
    , 'Duplica el valor del siguiente evento positivo', 500, 'MULTIPLY', 2
    , null, 'positive', true]
  , [DEMO_SKILL_IDS.auraShield, 'Aura Shield'
    , 'Reduce a la mitad el siguiente evento negativo', 400, 'SHIELD', 50
    , null, 'negative', true]
  , [DEMO_SKILL_IDS.secondChance, 'Second Chance'
    , 'Permite solicitar un nuevo procesamiento de una tirada', 800
    , 'SECOND_CHANCE', null, null, null, true]
  , [DEMO_SKILL_IDS.antiCringe, 'Anti-Cringe'
    , 'Limita a 100 una penalización de categoría Cringe', 1000, 'CAP', 100
    , 'Cringe', 'negative', false]
] as const

// Running it again changes nothing (R4). The store opens on 2026-01-01 and
// has no end.
export async function seedDemoSkills (database: Sequelize): Promise<void> {
  await database.transaction(async function saveSkills (transaction) {
    for (const [id, name, description, price, effect, effectValue, category
      , impact, consumable] of DEMO_SKILLS) {
      await database.query(`INSERT INTO skills (id, name, description, price
        , valid_from, effect, effect_value, condition_category
        , condition_impact, consumable)
        VALUES ($1, $2, $3, $4, '2026-01-01T00:00:00Z', $5, $6, $7, $8, $9)
        ON CONFLICT DO NOTHING`
      , { bind: [id, name, description, price, effect, effectValue, category
        , impact, consumable], transaction })
    }
  })
}
