import type { QueryInterface } from 'sequelize'
import { protectHistory, runInTransaction } from '../migration'

// The Second Chances of F16 (ADR-0016): which roll was reprocessed, which
// event it invalidated and the Skill as it was. One per roll, so a repeated
// request spends no second unit (R4). History: rows never change (R5,
// ADR-0002). The event and the farmer belong to other modules, so their ids
// have no foreign key (ADR-0001, rule 3).
export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    CREATE TABLE second_chances (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      roll_id UUID NOT NULL REFERENCES aura_rolls (id),
      event_id UUID NOT NULL,
      farmer_id UUID NOT NULL,
      skill JSONB NOT NULL,
      used_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT second_chances_roll UNIQUE (roll_id)
    );
    ${protectHistory('second_chances')}
  `)
}

export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, 'DROP TABLE second_chances;')
}
