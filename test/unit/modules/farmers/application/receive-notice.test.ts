import type {
  NoticeVerification
} from '../../../../../src/modules/farmers/application/ports'
import {
  createReceiveNotice
} from '../../../../../src/modules/farmers/application/receive-notice'
import type {
  Notice
} from '../../../../../src/modules/farmers/domain/registration-request'
import { createLogger } from '../../../../../src/platform/logger'
import { captureLogs } from '../../../platform/log-capture'
import { createInMemoryRegistrationRepository } from '../in-memory-adapters'

const REQUEST = {
  id: 'request-1'
  , userId: 'user-1'
  , fullName: 'Ana Pérez'
  , specialties: ['aura de fuego']
  , status: 'PENDING'
  , nationalFarmerNumber: null
  , version: 1
} as const

function approved (version: number): Notice {
  return { registrationRequestId: REQUEST.id, status: 'APPROVED'
    , nationalFarmerNumber: 'NNF-000001', version }
}

function setUp (): {
  requests: ReturnType<typeof createInMemoryRegistrationRepository>
  logs: ReturnType<typeof captureLogs>
  receive: (verification: NoticeVerification) => Promise<string>
} {
  const requests = createInMemoryRegistrationRepository()
  requests.requests.push({ ...REQUEST, specialties: [...REQUEST.specialties] })
  const logs = captureLogs()
  const logger = createLogger('info', logs.destination)
  return {
    requests
    , logs
    , receive: async function receive (verification) {
      const receiveNotice = createReceiveNotice(function verify () {
        return Promise.resolve(verification)
      }, requests, logger)
      return await receiveNotice('token')
    }
  }
}

describe('receiveNotice', function describeReceiveNotice () {
  it('applies a newer notice and gives the Farmer role'
    , async function applies () {
      const { requests, logs, receive } = setUp()

      expect(await receive({ status: 'valid', notice: approved(2) }))
        .toBe('applied')

      expect(requests.requests[0]).toMatchObject({ status: 'APPROVED'
        , nationalFarmerNumber: 'NNF-000001', version: 2 })
      expect(requests.farmers.has('user-1')).toBe(true)
      expect(logs.lines).toContainEqual(expect.objectContaining({
        level: 'info', msg: 'CNA notice applied', service: 'cna'
        , farmerId: 'user-1', registrationRequestId: 'request-1'
      }))
    })

  it('discards the same notice when it comes again'
    , async function discardsDuplicate () {
      const { requests, receive } = setUp()
      await receive({ status: 'valid', notice: approved(2) })
      requests.farmers.clear()

      expect(await receive({ status: 'valid', notice: approved(2) }))
        .toBe('stale')
      expect(requests.farmers.has('user-1')).toBe(false)
    })

  it('discards an old notice that arrives after a newer one'
    , async function discardsOld () {
      const { requests, receive } = setUp()
      await receive({ status: 'valid', notice: { ...approved(3)
        , status: 'SUSPENDED' } })

      expect(await receive({ status: 'valid', notice: approved(2) }))
        .toBe('stale')
      expect(requests.requests[0].status).toBe('SUSPENDED')
      expect(requests.farmers.has('user-1')).toBe(false)
    })

  it('logs an invalid signature as a warning'
    , async function warnsInvalid () {
      const { logs, receive } = setUp()
      expect(await receive({ status: 'invalid' })).toBe('invalid-signature')
      expect(logs.lines).toContainEqual(expect.objectContaining({
        level: 'warn', msg: 'CNA notice with an invalid signature' }))
    })

  it('logs a notice that reopens a request while another blocks as an error'
    , async function errorsOnReopening () {
      const { requests, logs, receive } = setUp()
      requests.requests.push({ ...REQUEST, id: 'request-2', specialties: []
        , status: 'PENDING', version: 0 })
      requests.requests[0].status = 'REJECTED'

      expect(await receive({ status: 'valid', notice: approved(2) }))
        .toBe('another-request-blocks')
      expect(logs.lines).toContainEqual(expect.objectContaining({
        level: 'error'
        , msg: 'CNA notice that reopens a request while another one blocks' }))
    })

  it('logs a taken national farmer number as an error'
    , async function errorsOnTakenNumber () {
      const { requests, logs, receive } = setUp()
      requests.requests.push({ ...REQUEST, id: 'request-2', userId: 'user-2'
        , specialties: [], status: 'APPROVED'
        , nationalFarmerNumber: 'NNF-000001', version: 2 })

      expect(await receive({ status: 'valid', notice: approved(2) }))
        .toBe('national-farmer-number-taken')
      expect(logs.lines).toContainEqual(expect.objectContaining({
        level: 'error' }))
    })

  it('reports an unknown request', async function reportsUnknown () {
    const { receive } = setUp()
    expect(await receive({ status: 'valid', notice: { ...approved(2)
      , registrationRequestId: 'missing' } })).toBe('not-found')
  })
})
