import type { QueryInterface } from 'sequelize'
import { runInTransaction } from '../migration'

// The Aura Events and the scores they move (F9, F10, ADR-0013).
//
// An event is history: only invalidated_at changes, once, when Second
// Chance reprocesses the roll; annulling an event compensates it instead
// (ADR-0014, ADR-0015). Its origin never repeats, so a repeated notice
// inserts nothing, and a roll has one valid event.
//
// The score of a Farmer in a battle changes in the transaction of the event,
// and its trigger passes the difference to the global score, which nothing
// else may write. Neither score table loses rows.
export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    CREATE TABLE aura_events (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      roll_id UUID NOT NULL,
      battle_id UUID NOT NULL,
      farmer_id UUID NOT NULL REFERENCES users (id),
      category TEXT NOT NULL,
      impact TEXT NOT NULL CHECK (impact IN ('positive', 'negative')),
      magnitude TEXT NOT NULL
        CHECK (magnitude IN ('minor', 'medium', 'high', 'epic')),
      evaluated_by TEXT NOT NULL CHECK (evaluated_by IN ('ai', 'moderator')),
      source_id UUID NOT NULL UNIQUE,
      moderator_id UUID,
      battle_rule_ids UUID[] NOT NULL,
      applied_rule_id UUID,
      base_value INTEGER NOT NULL,
      result INTEGER NOT NULL,
      score_before INTEGER NOT NULL,
      score_after INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      invalidated_at TIMESTAMPTZ,
      CHECK ((evaluated_by = 'moderator') = (moderator_id IS NOT NULL)),
      CHECK (score_after = score_before + result)
    );
    CREATE UNIQUE INDEX aura_events_one_valid_per_roll ON aura_events (roll_id)
      WHERE invalidated_at IS NULL;
    CREATE INDEX aura_events_battle ON aura_events (battle_id, created_at);

    CREATE FUNCTION reject_aura_event_change() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP = 'UPDATE' AND OLD.invalidated_at IS NULL
        AND NEW.invalidated_at IS NOT NULL
        AND (to_jsonb(NEW) - 'invalidated_at')
          = (to_jsonb(OLD) - 'invalidated_at')
      THEN
        RETURN NEW;
      END IF;
      RAISE EXCEPTION 'aura_events is append-only: % is not allowed, '
        'only invalidating an event', TG_OP;
    END
    $$;

    CREATE TRIGGER aura_events_reject_change
      BEFORE UPDATE OR DELETE ON aura_events
      FOR EACH ROW EXECUTE FUNCTION reject_aura_event_change();

    CREATE TRIGGER aura_events_reject_truncate
      BEFORE TRUNCATE ON aura_events
      FOR EACH STATEMENT EXECUTE FUNCTION reject_history_change();

    CREATE TABLE battle_scores (
      battle_id UUID NOT NULL,
      farmer_id UUID NOT NULL REFERENCES users (id),
      score INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (battle_id, farmer_id)
    );

    CREATE TABLE farmer_scores (
      farmer_id UUID PRIMARY KEY REFERENCES users (id),
      score INTEGER NOT NULL DEFAULT 0
    );

    -- The global score is the sum of the battles: each change of a battle
    -- passes its difference, and creates the global row the first time. A
    -- new battle row at 0 changes nothing, so it does not touch the global:
    -- the global is locked only by the last step of an event (ADR-0013), and
    -- a Farmer without a global row has 0.
    CREATE FUNCTION add_to_farmer_score() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      INSERT INTO farmer_scores (farmer_id, score)
      VALUES (NEW.farmer_id, NEW.score - coalesce(OLD.score, 0))
      ON CONFLICT (farmer_id)
      DO UPDATE SET score = farmer_scores.score + excluded.score;
      RETURN NEW;
    END
    $$;

    CREATE TRIGGER battle_scores_insert_to_farmer_score
      AFTER INSERT ON battle_scores
      FOR EACH ROW WHEN (NEW.score <> 0)
      EXECUTE FUNCTION add_to_farmer_score();

    CREATE TRIGGER battle_scores_update_to_farmer_score
      AFTER UPDATE OF score ON battle_scores
      FOR EACH ROW WHEN (NEW.score <> OLD.score)
      EXECUTE FUNCTION add_to_farmer_score();

    -- A row moved to another battle or Farmer would leave the global wrong.
    CREATE FUNCTION reject_battle_score_key_change() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'battle_scores: the battle and the Farmer of a score '
        'do not change';
    END
    $$;

    CREATE TRIGGER battle_scores_reject_key_change
      BEFORE UPDATE OF battle_id, farmer_id ON battle_scores
      FOR EACH ROW EXECUTE FUNCTION reject_battle_score_key_change();

    -- Only that trigger writes the global score: a write from anywhere else
    -- runs at depth 1 and would leave it out of sync.
    CREATE FUNCTION reject_direct_farmer_score() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      IF pg_trigger_depth() < 2 THEN
        RAISE EXCEPTION 'farmer_scores is written only by the trigger of '
          'battle_scores';
      END IF;
      RETURN NEW;
    END
    $$;

    CREATE TRIGGER farmer_scores_only_from_battles
      BEFORE INSERT OR UPDATE ON farmer_scores
      FOR EACH ROW EXECUTE FUNCTION reject_direct_farmer_score();

    CREATE TRIGGER battle_scores_reject_delete
      BEFORE DELETE ON battle_scores
      FOR EACH ROW EXECUTE FUNCTION reject_history_change();
    CREATE TRIGGER battle_scores_reject_truncate
      BEFORE TRUNCATE ON battle_scores
      FOR EACH STATEMENT EXECUTE FUNCTION reject_history_change();
    CREATE TRIGGER farmer_scores_reject_delete
      BEFORE DELETE ON farmer_scores
      FOR EACH ROW EXECUTE FUNCTION reject_history_change();
    CREATE TRIGGER farmer_scores_reject_truncate
      BEFORE TRUNCATE ON farmer_scores
      FOR EACH STATEMENT EXECUTE FUNCTION reject_history_change();
  `)
}

export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    DROP TABLE farmer_scores;
    DROP FUNCTION reject_direct_farmer_score();
    DROP TABLE battle_scores;
    DROP FUNCTION reject_battle_score_key_change();
    DROP FUNCTION add_to_farmer_score();
    DROP TABLE aura_events;
    DROP FUNCTION reject_aura_event_change();
  `)
}
