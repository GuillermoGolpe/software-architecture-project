import type { QueryInterface } from 'sequelize'
import { protectHistory, runInTransaction } from '../migration'

// The order of the score changes of each battle, the compensating entries
// and the Aura Moments (F11, F18, ADR-0014).
//
// Every change of a battle locks its row of battle_sequences first and takes
// the next number, so the events and the compensations of a battle have one
// order without gaps, and the Aura Moments are detected on it.
export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    CREATE TABLE battle_sequences (
      battle_id UUID PRIMARY KEY,
      last_sequence INTEGER NOT NULL DEFAULT 0 CHECK (last_sequence >= 0)
    );

    -- The events saved before this migration take their order by creation.
    -- The trigger of history is disabled only to number them.
    ALTER TABLE aura_events ADD COLUMN sequence INTEGER,
      ADD COLUMN applied_skill JSONB;
    ALTER TABLE aura_events DISABLE TRIGGER aura_events_reject_change;
    UPDATE aura_events SET sequence = numbered.sequence
    FROM (
      SELECT id, row_number() OVER (PARTITION BY battle_id
        ORDER BY created_at, id) AS sequence
      FROM aura_events
    ) AS numbered
    WHERE aura_events.id = numbered.id;
    ALTER TABLE aura_events ENABLE TRIGGER aura_events_reject_change;
    ALTER TABLE aura_events ALTER COLUMN sequence SET NOT NULL,
      ADD CONSTRAINT aura_events_battle_sequence
        UNIQUE (battle_id, sequence);
    INSERT INTO battle_sequences (battle_id, last_sequence)
    SELECT battle_id, max(sequence) FROM aura_events GROUP BY battle_id;
    -- So a compensation can only be of the battle and Farmer of its event.
    ALTER TABLE aura_events ADD CONSTRAINT aura_events_event_of
      UNIQUE (id, battle_id, farmer_id);

    -- F18: a correction never changes the event; it moves the score back.
    CREATE TABLE compensating_entries (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      event_id UUID NOT NULL,
      -- null in Second Chance, which no dispute starts.
      dispute_id UUID,
      battle_id UUID NOT NULL,
      farmer_id UUID NOT NULL REFERENCES users (id),
      amount INTEGER NOT NULL,
      score_before INTEGER NOT NULL,
      score_after INTEGER NOT NULL,
      sequence INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      FOREIGN KEY (event_id, battle_id, farmer_id)
        REFERENCES aura_events (id, battle_id, farmer_id),
      CHECK (score_after = score_before + amount),
      CONSTRAINT compensating_entries_battle_sequence
        UNIQUE (battle_id, sequence)
    );
    CREATE INDEX compensating_entries_farmer ON compensating_entries
      (farmer_id, created_at);
    ${protectHistory('compensating_entries')}

    -- The six kinds of F11; the change is an event or a compensation.
    CREATE TABLE aura_moments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      kind TEXT NOT NULL CHECK (kind IN ('leader_change', 'tie', 'comeback'
        , 'positive_streak', 'extraordinary_loss', 'record')),
      battle_id UUID NOT NULL,
      farmer_id UUID NOT NULL REFERENCES users (id),
      change_kind TEXT NOT NULL
        CHECK (change_kind IN ('event', 'compensation')),
      change_id UUID NOT NULL,
      sequence INTEGER NOT NULL,
      detail JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX aura_moments_battle ON aura_moments (battle_id, sequence);
    ${protectHistory('aura_moments')}

    CREATE INDEX aura_events_farmer ON aura_events (farmer_id, created_at);

    -- What the queries read as one list of score changes (F12, F19).
    CREATE VIEW score_changes AS
      SELECT 'event' AS kind, id, id AS event_id, battle_id, farmer_id
        , sequence, result AS amount, score_before, score_after, created_at
      FROM aura_events
      UNION ALL
      SELECT 'compensation', id, event_id, battle_id, farmer_id, sequence
        , amount, score_before, score_after, created_at
      FROM compensating_entries;
  `)
}

export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    DROP VIEW score_changes;
    DROP INDEX aura_events_farmer;
    DROP TABLE aura_moments;
    DROP TABLE compensating_entries;
    ALTER TABLE aura_events DROP CONSTRAINT aura_events_event_of,
      DROP CONSTRAINT aura_events_battle_sequence;
    ALTER TABLE aura_events DROP COLUMN sequence,
      DROP COLUMN applied_skill;
    DROP TABLE battle_sequences;
  `)
}
