import type { QueryInterface } from 'sequelize'
import { runInTransaction } from '../migration'

// The list of the moderators reads the rolls in review, oldest first (F17,
// feature stage-4-moderation, D1). Only a few rolls are ever in review, so a
// partial index keeps it fast without growing with every roll.
export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    CREATE INDEX aura_rolls_in_review ON aura_rolls (registered_at, id)
      WHERE status = 'IN_REVIEW';
  `)
}

export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, 'DROP INDEX aura_rolls_in_review;')
}
