import type { QueryInterface } from 'sequelize'
import { seedDemoRules } from '../demo-rules'

// The categories of the letter and the rules of the demo battle (ADR-0010).
export async function up (queryInterface: QueryInterface): Promise<void> {
  await seedDemoRules(queryInterface.sequelize)
}

export { rejectDemoUndo as down } from '../demo-users'
