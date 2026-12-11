import type { QueryInterface } from 'sequelize'
import { runInTransaction } from '../migration'

// Categories, scoring rules and the rules each battle took (F8, ADR-0010).
//
// A rule is history (ADR-0002): its trigger only lets in_force go from true
// to false, once, so a rule that an event used never changes and never comes
// back. The uses keep the rules of each battle, its "rules version", so they
// are history too: releasing one only fills released_at, once.
//
// A category is not history: it can be deleted while no rule in force uses
// it, because rules and evaluations keep its name as text. Battles belong to
// battles, so battle_id has no foreign key (ADR-0001, rule 3).
export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    CREATE TABLE categories (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL CHECK (name <> '' AND name = btrim(name)),
      description TEXT NOT NULL CHECK (description <> '')
    );
    -- Deportiva and deportiva would be the same category for a person.
    CREATE UNIQUE INDEX categories_name ON categories (lower(name));

    CREATE TABLE scoring_rules (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      category TEXT NOT NULL,
      impact TEXT NOT NULL CHECK (impact IN ('positive', 'negative')),
      magnitude TEXT NOT NULL
        CHECK (magnitude IN ('minor', 'medium', 'high', 'epic')),
      value INTEGER NOT NULL,
      in_force BOOLEAN NOT NULL DEFAULT true,
      CHECK ((impact = 'positive' AND value >= 0)
        OR (impact = 'negative' AND value <= 0))
    );
    CREATE INDEX scoring_rules_in_force ON scoring_rules (category)
      WHERE in_force;

    CREATE FUNCTION reject_scoring_rule_change() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP = 'UPDATE' AND OLD.in_force AND NOT NEW.in_force
        AND (NEW.id, NEW.category, NEW.impact, NEW.magnitude, NEW.value)
          = (OLD.id, OLD.category, OLD.impact, OLD.magnitude, OLD.value)
      THEN
        RETURN NEW;
      END IF;
      RAISE EXCEPTION 'scoring_rules is append-only: % is not allowed, '
        'only switching a rule off', TG_OP;
    END
    $$;

    CREATE TRIGGER scoring_rules_reject_change
      BEFORE UPDATE OR DELETE ON scoring_rules
      FOR EACH ROW EXECUTE FUNCTION reject_scoring_rule_change();

    CREATE TRIGGER scoring_rules_reject_truncate
      BEFORE TRUNCATE ON scoring_rules
      FOR EACH STATEMENT EXECUTE FUNCTION reject_history_change();

    -- The combination is copied from the rule, so the database itself stops
    -- two rules with the same combination in one battle.
    CREATE TABLE scoring_rule_uses (
      battle_id UUID NOT NULL,
      rule_id UUID NOT NULL REFERENCES scoring_rules (id),
      category TEXT NOT NULL,
      impact TEXT NOT NULL,
      magnitude TEXT NOT NULL,
      released_at TIMESTAMPTZ,
      PRIMARY KEY (battle_id, rule_id),
      UNIQUE (battle_id, category, impact, magnitude)
    );
    CREATE INDEX scoring_rule_uses_unreleased ON scoring_rule_uses (rule_id)
      WHERE released_at IS NULL;

    CREATE FUNCTION reject_scoring_rule_use_change() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP = 'UPDATE' AND OLD.released_at IS NULL
        AND NEW.released_at IS NOT NULL
        AND (NEW.battle_id, NEW.rule_id, NEW.category, NEW.impact
          , NEW.magnitude)
          = (OLD.battle_id, OLD.rule_id, OLD.category, OLD.impact
          , OLD.magnitude)
      THEN
        RETURN NEW;
      END IF;
      RAISE EXCEPTION 'scoring_rule_uses is append-only: % is not allowed, '
        'only releasing a use', TG_OP;
    END
    $$;

    CREATE TRIGGER scoring_rule_uses_reject_change
      BEFORE UPDATE OR DELETE ON scoring_rule_uses
      FOR EACH ROW EXECUTE FUNCTION reject_scoring_rule_use_change();

    CREATE TRIGGER scoring_rule_uses_reject_truncate
      BEFORE TRUNCATE ON scoring_rule_uses
      FOR EACH STATEMENT EXECUTE FUNCTION reject_history_change();
  `)
}

export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    DROP TABLE scoring_rule_uses;
    DROP FUNCTION reject_scoring_rule_use_change();
    DROP TABLE scoring_rules;
    DROP FUNCTION reject_scoring_rule_change();
    DROP TABLE categories;
  `)
}
