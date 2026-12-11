import type { QueryInterface } from 'sequelize'
import { requireVariable } from '../../config'
import { DEMO_FARMER, seedDemoUser } from '../demo-users'

// The farmer that bruno/aura-rolls/ logs in with. It takes part in the demo
// battles of aura-rolls, which refer to its fixed id.
export async function up (queryInterface: QueryInterface): Promise<void> {
  await seedDemoUser(queryInterface.sequelize
    , requireVariable(process.env, 'AUTH_SERVICE_URL'), DEMO_FARMER)
}

export { rejectDemoUndo as down } from '../demo-users'
