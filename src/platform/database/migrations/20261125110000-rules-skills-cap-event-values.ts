import type { QueryInterface } from 'sequelize'
import { runInTransaction } from '../migration'

// The caps of MAX_RULE_VALUE (rules) and MAX_MULTIPLIER (skills) also in the
// database, so no row from anywhere makes an event overflow the INTEGER of its
// result (ADR-0002). An effect other than Second Chance always has a
// value: the check of its range lets a null through, as SQL does.
export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    ALTER TABLE scoring_rules ADD CONSTRAINT scoring_rules_value_cap
      CHECK (value BETWEEN -1000000 AND 1000000);
    ALTER TABLE skills ADD CONSTRAINT skills_multiplier_cap
      CHECK (effect <> 'MULTIPLY' OR effect_value <= 2000);
    ALTER TABLE skills ADD CONSTRAINT skills_effect_value_present
      CHECK (effect = 'SECOND_CHANCE' OR effect_value IS NOT NULL);
  `)
}

export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    ALTER TABLE skills DROP CONSTRAINT skills_effect_value_present;
    ALTER TABLE skills DROP CONSTRAINT skills_multiplier_cap;
    ALTER TABLE scoring_rules DROP CONSTRAINT scoring_rules_value_cap;
  `)
}
