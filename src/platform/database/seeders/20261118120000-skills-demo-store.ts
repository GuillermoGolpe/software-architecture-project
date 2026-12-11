import type { QueryInterface } from 'sequelize'
import { seedDemoSkills } from '../demo-skills'

// The Skills of the demo store, after the categories they name.
export async function up (queryInterface: QueryInterface): Promise<void> {
  await seedDemoSkills(queryInterface.sequelize)
}

export { rejectDemoUndo as down } from '../demo-users'
