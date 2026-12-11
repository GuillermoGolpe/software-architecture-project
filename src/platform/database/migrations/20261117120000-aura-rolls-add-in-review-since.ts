import type { QueryInterface } from 'sequelize'
import { runInTransaction } from '../migration'

// When a roll went to review, so the metrics measure how long a Moderator
// takes to decide (F17, ADR-0009). Null until the roll goes to review.
export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface
    , 'ALTER TABLE aura_rolls ADD COLUMN in_review_since TIMESTAMPTZ;')
}

export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface
    , 'ALTER TABLE aura_rolls DROP COLUMN in_review_since;')
}
