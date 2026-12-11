import type { Sequelize } from 'sequelize'
import {
  createQueryRows
  , isUniqueViolation
} from '../../../../platform/database/query'
import { recordOperation } from '../../../../platform/operations'
import { parseId } from '../../../../platform/schemas'
import type { SetFarmerRole } from '../../../users/index'
import type {
  NoticeApplication
  , RegistrationRepository
} from '../../application/ports'
import {
  grantsFarmerRole
  , type Notice
  , type RegistrationRequest
} from '../../domain/registration-request'

const ONE_BLOCKING_PER_USER = 'registration_requests_one_blocking_per_user'
const UNIQUE_NATIONAL_FARMER_NUMBER
  = 'registration_requests_national_farmer_number_key'

const REQUEST_COLUMNS = `id, user_id AS "userId", full_name AS "fullName"
  , specialties, status, national_farmer_number AS "nationalFarmerNumber"
  , version`

export function createPostgresRegistrationRepository (
  database: Sequelize
  , setFarmerRole: SetFarmerRole
): RegistrationRepository {
  const queryRows = createQueryRows(database)

  async function exists (id: string): Promise<boolean> {
    const rows = await queryRows(
      'SELECT 1 FROM registration_requests WHERE id = $1', [id])
    return rows.length > 0
  }

  // One conditional UPDATE decides: a duplicated or old notice updates no
  // row, and two notices at once are ordered by the row lock (ADR-0007).
  async function applyInTransaction (
    notice: Notice
  ): Promise<NoticeApplication> {
    return await database.transaction(async function apply (transaction) {
      const [updated] = await queryRows<{ userId: string }>(`
        UPDATE registration_requests
        SET status = $2, national_farmer_number = $3, version = $4
          , updated_at = now()
        WHERE id = $1 AND version < $4
        RETURNING user_id AS "userId"
      `, [notice.registrationRequestId, notice.status
        , notice.nationalFarmerNumber, notice.version], transaction)
      if (updated === undefined) {
        return { status: 'stale' }
      }
      await setFarmerRole(transaction, updated.userId
        , grantsFarmerRole(notice.status))
      await recordOperation(database, transaction, {
        actor: { type: 'service', id: 'cna' }
        , action: `REGISTRATION_${notice.status}`
        , entityType: 'registration-request'
        , entityId: notice.registrationRequestId
        , requestId: null
      })
      return { status: 'applied', userId: updated.userId }
    })
  }

  return {
    findLatest: async function findLatest (userId) {
      const [request] = await queryRows<RegistrationRequest>(`
        SELECT ${REQUEST_COLUMNS} FROM registration_requests
        WHERE user_id = $1 ORDER BY requested_at DESC LIMIT 1
      `, [userId])
      return request ?? null
    }
    , create: async function create (request, requestId) {
      try {
        await database.transaction(async function save (transaction) {
          await queryRows(`
            INSERT INTO registration_requests
              (id, user_id, full_name, specialties, status, version)
            VALUES ($1, $2, $3, $4, $5, $6)
          `, [request.id, request.userId, request.fullName
            , request.specialties, request.status, request.version]
          , transaction)
          await recordOperation(database, transaction, {
            actor: { type: 'user', id: request.userId }
            , action: 'REGISTRATION_REQUESTED'
            , entityType: 'registration-request'
            , entityId: request.id
            , requestId
          })
        })
        return 'created'
      } catch (error) {
        if (isUniqueViolation(error, ONE_BLOCKING_PER_USER)) {
          return 'already-exists'
        }
        throw error
      }
    }
    , applyNotice: async function applyNotice (notice) {
      if (parseId(notice.registrationRequestId) === null) {
        return { status: 'not-found' }
      }
      try {
        const result = await applyInTransaction(notice)
        if (result.status === 'stale'
          && !await exists(notice.registrationRequestId)) {
          return { status: 'not-found' }
        }
        return result
      } catch (error) {
        if (isUniqueViolation(error, UNIQUE_NATIONAL_FARMER_NUMBER)) {
          return { status: 'national-farmer-number-taken' }
        }
        // A notice that reopens an observed or rejected request of a user
        // who already asked again: ADR-0007 does not check transitions, so
        // the index of one blocking request per user is the one that stops it.
        if (isUniqueViolation(error, ONE_BLOCKING_PER_USER)) {
          return { status: 'another-request-blocks' }
        }
        throw error
      }
    }
  }
}
