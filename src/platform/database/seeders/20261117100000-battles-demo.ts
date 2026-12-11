import type { QueryInterface, Sequelize, Transaction } from 'sequelize'
import { requireVariable } from '../../config'
import {
  DEMO_ACTIVE_BATTLE_ID
  , DEMO_FARMER_ID
  , DEMO_FINISHED_BATTLE_ID
  , DEMO_RULE_IDS
} from '../demo-ids'
import {
  DEMO_ADMIN
  , DEMO_FARMER
  , DEMO_RIVAL
  , seedDemoUser
} from '../demo-users'

// Long enough that the active battle stays inside its window for the whole
// course (F5): five years.
const ACTIVE_MINUTES = 5 * 365 * 24 * 60
const FINISHED_MINUTES = 60

// The battles that the demo farmer rolls in (bruno/aura-rolls/,
// ai-failures/ and moderation/), with both farmers enabled by the CNA.
// Running it again changes nothing.
export async function up (queryInterface: QueryInterface): Promise<void> {
  const database = queryInterface.sequelize
  await seedDemoUser(database
    , requireVariable(process.env, 'AUTH_SERVICE_URL'), DEMO_RIVAL)
  await database.transaction(async function seedBattles (transaction) {
    const rivalId = await findUserId(database, DEMO_RIVAL.email, transaction)
    const adminId = await findUserId(database, DEMO_ADMIN.email, transaction)
    await approveLicence(database, DEMO_FARMER_ID, DEMO_FARMER.email
      , transaction)
    await approveLicence(database, rivalId, DEMO_RIVAL.email, transaction)
    const participants = [DEMO_FARMER_ID, rivalId]
    await insertBattle(database, {
      id: DEMO_ACTIVE_BATTLE_ID
      , status: 'IN_PROGRESS'
      , durationMinutes: ACTIVE_MINUTES
    }, adminId, participants, transaction)
    await insertBattle(database, {
      id: DEMO_FINISHED_BATTLE_ID
      , status: 'FINISHED'
      , durationMinutes: FINISHED_MINUTES
    }, adminId, participants, transaction)
  })
}

export { rejectDemoUndo as down } from '../demo-users'

async function findUserId (
  database: Sequelize
  , email: string
  , transaction: Transaction
): Promise<string> {
  const [rows] = await database.query('SELECT id FROM users WHERE email = $1'
    , { bind: [email], transaction })
  const [user] = rows as Array<{ id: string }>
  if (user === undefined) {
    throw new Error(`${email} is missing: run all the seeders in order`)
  }
  return user.id
}

// As if the CNA had approved it, with a demo NNF that the simulator never
// gives (it gives NNF- and 12 hex digits).
async function approveLicence (
  database: Sequelize
  , userId: string
  , email: string
  , transaction: Transaction
): Promise<void> {
  await database.query(`
    INSERT INTO registration_requests
      (id, user_id, full_name, specialties, status, national_farmer_number
        , version)
    SELECT gen_random_uuid(), $1, $2, ARRAY['demo'], 'APPROVED', $3, 1
    WHERE NOT EXISTS (
      SELECT 1 FROM registration_requests WHERE user_id = $1)`
  , { bind: [userId, email, `NNF-DEMO-${email}`], transaction })
  // A request left by a manual test, such as a rejected one, keeps the
  // insert out and the battles would not take the farmer.
  const [rows] = await database.query(`
    SELECT 1 FROM registration_requests
    WHERE user_id = $1 AND status = 'APPROVED'`
  , { bind: [userId], transaction })
  if (rows.length === 0) {
    throw new Error(`${email} has a request that is not approved: `
      + 'recreate the database and run the migrations and seeders again')
  }
}

interface DemoBattle {
  id: string
  status: 'IN_PROGRESS' | 'FINISHED'
  durationMinutes: number
}

async function insertBattle (
  database: Sequelize
  , battle: DemoBattle
  , createdBy: string
  , participants: string[]
  , transaction: Transaction
): Promise<void> {
  await database.query(`
    INSERT INTO battles
      (id, modality, starts_at, duration_minutes, rule_ids, status, created_by)
    VALUES ($1, 'uno contra uno', now(), $2, $3, $4, $5)
    ON CONFLICT (id) DO NOTHING`
  , { bind: [battle.id, battle.durationMinutes, Object.values(DEMO_RULE_IDS)
    , battle.status, createdBy], transaction })
  await database.query(`
    INSERT INTO battle_participants (battle_id, farmer_id)
    SELECT $1, unnest($2::uuid[])
    ON CONFLICT DO NOTHING`
  , { bind: [battle.id, participants], transaction })
}
