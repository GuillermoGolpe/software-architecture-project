import { randomUUID } from 'node:crypto'
import { QueryTypes, type Sequelize } from 'sequelize'
import {
  createPostgresRegistrationRepository
} from
  '../../../../src/modules/farmers/adapters/persistence/postgres-registrations'
import type {
  RegistrationRepository
} from '../../../../src/modules/farmers/application/ports'
import type {
  Notice
  , RegistrationRequest
  , Status
} from '../../../../src/modules/farmers/domain/registration-request'
import {
  createSetFarmerRole
} from '../../../../src/modules/users/adapters/persistence/postgres-farmer-role'
import { createTestDatabase } from '../../test-database'

describe('Postgres registration repository', function describeRepository () {
  let database: Sequelize
  let requests: RegistrationRepository

  beforeAll(function connect () {
    database = createTestDatabase()
    requests = createPostgresRegistrationRepository(database
      , createSetFarmerRole(database))
  })

  afterAll(async function disconnect () {
    await database.close()
  })

  // Each test uses its own user, without cleaning the database (ADR-0002).
  async function createUser (): Promise<string> {
    const [{ id }] = await database.query<{ id: string }>(`
      INSERT INTO users (email, auth_subject) VALUES ($1, $2) RETURNING id
    `, { bind: [`${randomUUID()}@example.com`, randomUUID()]
      , type: QueryTypes.SELECT })
    return id
  }

  function pending (userId: string): RegistrationRequest {
    return { id: randomUUID(), userId, fullName: 'Ana Pérez'
      , specialties: ['aura de fuego'], status: 'PENDING'
      , nationalFarmerNumber: null, version: 0 }
  }

  function notice (
    request: RegistrationRequest
    , status: Status
    , version: number
    , nationalFarmerNumber: string | null = `NNF-${request.id}`
  ): Notice {
    return { registrationRequestId: request.id, status, nationalFarmerNumber
      , version }
  }

  async function rolesOf (userId: string): Promise<string[]> {
    const rows = await database.query<{ role: string }>(
      'SELECT role FROM user_roles WHERE user_id = $1'
      , { bind: [userId], type: QueryTypes.SELECT })
    return rows.map(function readRole (row) {
      return row.role
    })
  }

  async function actionsOn (entityId: string): Promise<string[]> {
    const rows = await database.query<{ action: string }>(
      'SELECT action FROM operations WHERE entity_id = $1 ORDER BY id'
      , { bind: [entityId], type: QueryTypes.SELECT })
    return rows.map(function readAction (row) {
      return row.action
    })
  }

  async function createPending (): Promise<RegistrationRequest> {
    const request = pending(await createUser())
    await requests.create(request, 'request-1')
    return request
  }

  it('saves the request and finds it as the latest of the user'
    , async function savesRequest () {
      const request = await createPending()
      expect(await requests.findLatest(request.userId)).toEqual(request)
      expect(await actionsOn(request.id)).toEqual(['REGISTRATION_REQUESTED'])
    })

  it('keeps one blocking request per user, also for two at once'
    , async function keepsOneBlocking () {
      const userId = await createUser()
      const results = await Promise.all([
        requests.create(pending(userId), null)
        , requests.create(pending(userId), null)
      ])
      expect(results.sort()).toEqual(['already-exists', 'created'])
    })

  it('approves with the Farmer role and the operation in one transaction'
    , async function approves () {
      const request = await createPending()

      expect(await requests.applyNotice(notice(request, 'APPROVED', 2)))
        .toEqual({ status: 'applied', userId: request.userId })

      expect(await requests.findLatest(request.userId)).toMatchObject({
        status: 'APPROVED', nationalFarmerNumber: `NNF-${request.id}`
        , version: 2 })
      expect(await rolesOf(request.userId)).toEqual(['FARMER'])
      expect(await actionsOn(request.id))
        .toEqual(['REGISTRATION_REQUESTED', 'REGISTRATION_APPROVED'])
    })

  it('applies the same notice once, also when it arrives twice at once (R4)'
    , async function appliesOnce () {
      const request = await createPending()
      const approval = notice(request, 'APPROVED', 2)

      const results = await Promise.all([requests.applyNotice(approval)
        , requests.applyNotice(approval)])
      const again = await requests.applyNotice(approval)

      expect(results.map(function readStatus (result) {
        return result.status
      }).sort()).toEqual(['applied', 'stale'])
      expect(again).toEqual({ status: 'stale' })
      expect(await actionsOn(request.id))
        .toEqual(['REGISTRATION_REQUESTED', 'REGISTRATION_APPROVED'])
    })

  it('ignores an old notice that arrives after a newer one (R4)'
    , async function ignoresOld () {
      const request = await createPending()
      await requests.applyNotice(notice(request, 'APPROVED', 2))
      await requests.applyNotice(notice(request, 'SUSPENDED', 4))

      expect(await requests.applyNotice(notice(request, 'APPROVED', 3)))
        .toEqual({ status: 'stale' })
      expect(await requests.findLatest(request.userId))
        .toMatchObject({ status: 'SUSPENDED', version: 4 })
      expect(await rolesOf(request.userId)).toEqual([])
    })

  it('takes the role on suspension and gives it back when lifted (F3)'
    , async function followsSuspension () {
      const request = await createPending()
      await requests.applyNotice(notice(request, 'APPROVED', 2))
      await requests.applyNotice(notice(request, 'SUSPENDED', 3))
      expect(await rolesOf(request.userId)).toEqual([])

      await requests.applyNotice(notice(request, 'APPROVED', 4))
      expect(await rolesOf(request.userId)).toEqual(['FARMER'])
    })

  it('rejects a national farmer number another user has, changing nothing'
    , async function rejectsTakenNumber () {
      const first = await createPending()
      const second = await createPending()
      await requests.applyNotice(notice(first, 'APPROVED', 2, 'NNF-shared'))

      expect(await requests.applyNotice(
        notice(second, 'APPROVED', 2, 'NNF-shared')))
        .toEqual({ status: 'national-farmer-number-taken' })
      expect(await requests.findLatest(second.userId))
        .toMatchObject({ status: 'PENDING', version: 0 })
      expect(await rolesOf(second.userId)).toEqual([])
    })

  it('rejects reopening a request while another one of the user blocks'
    , async function rejectsReopening () {
      const rejected = await createPending()
      await requests.applyNotice(notice(rejected, 'REJECTED', 2))
      const again = pending(rejected.userId)
      await requests.create(again, 'request-2')

      expect(await requests.applyNotice(notice(rejected, 'APPROVED', 3)))
        .toEqual({ status: 'another-request-blocks' })
      expect(await requests.findLatest(rejected.userId))
        .toMatchObject({ id: again.id, status: 'PENDING' })
      expect(await rolesOf(rejected.userId)).toEqual([])
    })

  it.each([['an unknown id', randomUUID()], ['an id that is not a UUID'
    , 'request-1']])('reports %s as not found'
    , async function reportsUnknown (name, id) {
      expect(await requests.applyNotice({ registrationRequestId: id
        , status: 'APPROVED', nationalFarmerNumber: 'NNF-x', version: 2 }))
        .toEqual({ status: 'not-found' })
    })
})
