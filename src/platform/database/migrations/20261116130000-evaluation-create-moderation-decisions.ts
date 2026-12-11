import type { QueryInterface } from 'sequelize'
import {
  protectHistory
  , runInTransaction
  , unprotectHistory
} from '../migration'

// Created in the migration of the evaluations without the triggers.
const AI_HISTORY_TABLES = ['ai_evaluations', 'ai_invalid_answers']

// What each moderator decided on a roll in review (F17, ADR-0006). One row per
// decision, with the fields of a classification or of a rejection, and the
// CHECK keeps each case complete (feature stage-4-moderation, D4). Rolls and
// users belong to other modules, so their ids have no foreign key (ADR-0001,
// rule 3).
//
// The three tables of evaluation are history, so they get the triggers of
// ADR-0002, which the evaluations and the invalid answers lacked.
export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    CREATE TABLE moderation_decisions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      roll_id UUID NOT NULL,
      moderator_id UUID NOT NULL,
      decision TEXT NOT NULL CHECK (decision IN ('CLASSIFIED', 'REJECTED')),
      category TEXT,
      impact TEXT CHECK (impact IN ('positive', 'negative')),
      magnitude TEXT CHECK (magnitude IN ('minor', 'medium', 'high', 'epic')),
      reason TEXT CHECK (char_length(reason) BETWEEN 1 AND 2000),
      decided_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CHECK (
        (decision = 'CLASSIFIED' AND category IS NOT NULL
          AND impact IS NOT NULL AND magnitude IS NOT NULL AND reason IS NULL)
        OR (decision = 'REJECTED' AND reason IS NOT NULL
          AND category IS NULL AND impact IS NULL AND magnitude IS NULL)
      )
    );
    CREATE INDEX moderation_decisions_roll ON moderation_decisions (roll_id);
    ${['moderation_decisions', ...AI_HISTORY_TABLES].map(protectHistory)
      .join('\n')}
  `)
}

// The triggers of moderation_decisions go away with the table.
export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    ${AI_HISTORY_TABLES.map(unprotectHistory).join('\n')}
    DROP TABLE moderation_decisions;
  `)
}
