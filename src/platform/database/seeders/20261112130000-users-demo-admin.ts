import type { QueryInterface } from 'sequelize'
import { requireVariable } from '../../config'
import { DEMO_ADMIN, seedDemoUser } from '../demo-users'

// The Admin that bruno/roles/ logs in with.
export async function up (queryInterface: QueryInterface): Promise<void> {
  await seedDemoUser(queryInterface.sequelize
    , requireVariable(process.env, 'AUTH_SERVICE_URL'), DEMO_ADMIN)
}

export { rejectDemoUndo as down } from '../demo-users'
