import type { QueryInterface } from 'sequelize'
import { runInTransaction } from '../migration'

// A score adds up events with no limit on the rolls of a Farmer, so an
// INTEGER would overflow and the event that passes it would fail forever.
// An event stays an INTEGER: MAX_RULE_VALUE (rules) and MAX_MULTIPLIER
// (skills) keep it inside. The view and the triggers that read the columns
// are dropped and created again, as Postgres asks to change a type. Going
// down fails once a score passed an INTEGER, as it should: it would not fit.
const SCORE_CHANGES = `
  CREATE VIEW score_changes AS
    SELECT 'event' AS kind, id, id AS event_id, battle_id, farmer_id
      , sequence, result AS amount, score_before, score_after, created_at
    FROM aura_events
    UNION ALL
    SELECT 'compensation', id, event_id, battle_id, farmer_id, sequence
      , amount, score_before, score_after, created_at
    FROM compensating_entries;`

const FARMER_SCORE_TRIGGERS = `
  CREATE TRIGGER battle_scores_insert_to_farmer_score
    AFTER INSERT ON battle_scores
    FOR EACH ROW WHEN (NEW.score <> 0)
    EXECUTE FUNCTION add_to_farmer_score();
  CREATE TRIGGER battle_scores_update_to_farmer_score
    AFTER UPDATE OF score ON battle_scores
    FOR EACH ROW WHEN (NEW.score <> OLD.score)
    EXECUTE FUNCTION add_to_farmer_score();`

function setScoreType (type: string): string {
  return `
    DROP VIEW score_changes;
    DROP TRIGGER battle_scores_insert_to_farmer_score ON battle_scores;
    DROP TRIGGER battle_scores_update_to_farmer_score ON battle_scores;
    ALTER TABLE battle_scores ALTER COLUMN score TYPE ${type};
    ALTER TABLE farmer_scores ALTER COLUMN score TYPE ${type};
    ALTER TABLE aura_events ALTER COLUMN score_before TYPE ${type},
      ALTER COLUMN score_after TYPE ${type};
    ALTER TABLE compensating_entries ALTER COLUMN score_before TYPE ${type},
      ALTER COLUMN score_after TYPE ${type};
    ${FARMER_SCORE_TRIGGERS}
    ${SCORE_CHANGES}`
}

export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, setScoreType('BIGINT'))
}

export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, setScoreType('INTEGER'))
}
