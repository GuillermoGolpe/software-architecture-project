import type { Sequelize } from 'sequelize'
import { z } from 'zod'
import { readField } from '../schemas'
import { DEMO_FARMER_ID } from './demo-ids'

// The users that the Bruno collection logs in with
// (bruno/environments/local.bru). Demo only: the passwords are not secrets.
export interface DemoUser {
  // Fixed when other demo data refers to the user, like the battles of the
  // demo farmer.
  id: string | null
  email: string
  password: string
  role: 'ADMIN' | 'FARMER'
}

export const DEMO_ADMIN: DemoUser = {
  id: null
  , email: 'admin@auramax.demo'
  , password: 'demo-admin-password'
  , role: 'ADMIN'
}

// The Farmer role comes from the CNA licence (ADR-0007). The CNA simulator
// keeps its requests in memory, so the seeder writes the approved licence
// and the role as the farmers module would after the notice.
export const DEMO_FARMER: DemoUser & { id: string } = {
  id: DEMO_FARMER_ID
  , email: 'farmer@auramax.demo'
  , password: 'demo-farmer-password'
  , role: 'FARMER'
}

// The other participant of the demo battles: a battle has at least two
// (ADR-0008).
export const DEMO_RIVAL: DemoUser = {
  id: null
  , email: 'rival@auramax.demo'
  , password: 'demo-rival-password'
  , role: 'FARMER'
}

const TIMEOUT_MS = 2000
const HTTP_CREATED = 201
const HTTP_OK = 200

// A development tool, not the backend: one call to the simulator, without
// retries, that fails with a hint when it is not running.
async function registerAccount (
  authServiceUrl: string
  , user: DemoUser
): Promise<string> {
  let response: Response
  try {
    response = await fetch(`${authServiceUrl}/accounts`, {
      method: 'POST'
      , headers: { 'content-type': 'application/json' }
      , body: JSON.stringify({ email: user.email, password: user.password })
      , signal: AbortSignal.timeout(TIMEOUT_MS)
    })
  } catch (error) {
    throw new Error('The auth simulator did not answer: start it with '
      + 'npm run auth-simulator before npm run db:seed', { cause: error })
  }
  if (response.status !== HTTP_CREATED && response.status !== HTTP_OK) {
    throw new Error(`The auth simulator answered ${response.status}: `
      + 'check that it is in success mode')
  }
  const sub = readField(await response.json(), 'sub', z.string())
  if (sub === null) {
    throw new Error('The auth simulator answered without a sub')
  }
  return sub
}

// Running it again changes nothing (R4). If the simulator lost its accounts
// and gave a new sub, the user keeps its id and takes the new sub, and the
// role comes back if it was removed.
export async function seedDemoUser (
  database: Sequelize
  , authServiceUrl: string
  , user: DemoUser
): Promise<void> {
  const sub = await registerAccount(authServiceUrl, user)
  await database.transaction(async function saveUser (transaction) {
    const [rows] = await database.query(`
      INSERT INTO users (id, email, auth_subject)
      VALUES (coalesce($1::uuid, gen_random_uuid()), $2, $3)
      ON CONFLICT (email) DO UPDATE SET auth_subject = excluded.auth_subject
      RETURNING id`, { bind: [user.id, user.email, sub], transaction })
    const [{ id }] = rows as Array<{ id: string }>
    // Other demo data refers to the fixed id, so a user registered before
    // with the same email would break the demo without saying why.
    if (user.id !== null && id !== user.id) {
      throw new Error(`${user.email} already exists with another id: `
        + 'recreate the database and run the migrations and seeders again')
    }
    await database.query(`
      INSERT INTO user_roles (user_id, role) VALUES ($1, $2)
      ON CONFLICT DO NOTHING`, { bind: [id, user.role], transaction })
  })
}

// operations is append-only, so the demo data is not undone: recreate the
// database to start over.
export function rejectDemoUndo (): Promise<void> {
  return Promise.reject(new Error('The demo data has no undo: recreate the '
    + 'database and run the migrations again'))
}
