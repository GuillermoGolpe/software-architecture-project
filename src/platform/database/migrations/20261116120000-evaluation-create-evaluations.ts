import type { QueryInterface } from 'sequelize'
import { runInTransaction } from '../migration'

// What the AI answered for each roll (F7, ADR-0006). Both tables are
// append-only (ADR-0002): a valid answer is an evaluation, and an invalid one
// is kept apart to count it and to tell the AI what to fix (feature
// stage-4-ai-evaluation, D11). Rolls belong to aura-rolls, so roll_id has no
// foreign key (ADR-0001, rule 3). A roll may have several evaluations, for
// the reprocessing of Second Chance (stage 8).
//
// The confidence minimum is one row that the Administrator changes (F7). It
// starts at 0.7, because the letter gives no value (D12).
export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    CREATE TABLE ai_evaluations (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      roll_id UUID NOT NULL,
      decision TEXT NOT NULL
        CHECK (decision IN ('EVALUATED', 'IN_REVIEW', 'REJECTED')),
      category TEXT NOT NULL,
      impact TEXT NOT NULL CHECK (impact IN ('positive', 'negative')),
      magnitude TEXT NOT NULL
        CHECK (magnitude IN ('minor', 'medium', 'high', 'epic')),
      confidence DOUBLE PRECISION NOT NULL
        CHECK (confidence BETWEEN 0 AND 1),
      suggested_score DOUBLE PRECISION NOT NULL,
      is_concrete_action BOOLEAN NOT NULL,
      confidence_threshold DOUBLE PRECISION NOT NULL
        CHECK (confidence_threshold BETWEEN 0 AND 1),
      rubric_version INTEGER NOT NULL,
      categories JSONB NOT NULL,
      evaluated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX ai_evaluations_roll ON ai_evaluations (roll_id);

    CREATE TABLE ai_invalid_answers (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      roll_id UUID NOT NULL,
      reason TEXT NOT NULL,
      rubric_version INTEGER NOT NULL,
      answered_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX ai_invalid_answers_roll
      ON ai_invalid_answers (roll_id, answered_at);

    -- A single row: the key can only be true.
    CREATE TABLE evaluation_settings (
      id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
      confidence_threshold DOUBLE PRECISION NOT NULL
        CHECK (confidence_threshold BETWEEN 0 AND 1)
    );
    INSERT INTO evaluation_settings (confidence_threshold) VALUES (0.7);
  `)
}

export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    DROP TABLE evaluation_settings;
    DROP TABLE ai_invalid_answers;
    DROP TABLE ai_evaluations;
  `)
}
