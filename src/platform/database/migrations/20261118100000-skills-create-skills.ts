import type { QueryInterface } from 'sequelize'
import { runInTransaction } from '../migration'

// The Skills catalog that the Admin manages (F13, ADR-0011). A Skill is
// edited in place: what an event applied is kept by the event itself. Only
// consumable is fixed at creation, so nobody ends up with several units of a
// Skill that is never spent, and a trigger keeps it that way.
//
// Each effect has its own kind of value: a factor, a percentage, a maximum
// loss, or none. The conditions are optional: null means any.
export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    CREATE TABLE skills (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL CHECK (name <> '' AND name = btrim(name)),
      description TEXT NOT NULL CHECK (description <> ''),
      price INTEGER NOT NULL CHECK (price >= 0),
      valid_from TIMESTAMPTZ NOT NULL,
      valid_until TIMESTAMPTZ CHECK (valid_until > valid_from),
      effect TEXT NOT NULL
        CHECK (effect IN ('MULTIPLY', 'SHIELD', 'CAP', 'SECOND_CHANCE')),
      effect_value INTEGER,
      condition_category TEXT,
      condition_impact TEXT
        CHECK (condition_impact IN ('positive', 'negative')),
      condition_magnitude TEXT
        CHECK (condition_magnitude IN ('minor', 'medium', 'high', 'epic')),
      consumable BOOLEAN NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT true,
      CHECK (CASE effect
        WHEN 'MULTIPLY' THEN effect_value >= 2
        WHEN 'SHIELD' THEN effect_value BETWEEN 1 AND 100
        WHEN 'CAP' THEN effect_value >= 0
        ELSE effect_value IS NULL
      END)
    );
    CREATE UNIQUE INDEX skills_name ON skills (lower(name));

    CREATE FUNCTION reject_consumable_change() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.consumable <> OLD.consumable THEN
        RAISE EXCEPTION 'skills: consumable is fixed at creation';
      END IF;
      RETURN NEW;
    END
    $$;

    CREATE TRIGGER skills_reject_consumable_change
      BEFORE UPDATE ON skills
      FOR EACH ROW EXECUTE FUNCTION reject_consumable_change();
  `)
}

export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    DROP TABLE skills;
    DROP FUNCTION reject_consumable_change();
  `)
}
