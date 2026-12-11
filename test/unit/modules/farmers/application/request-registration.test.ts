import {
  createRequestRegistration
  , RegistrationRequestError
} from '../../../../../src/modules/farmers/application/request-registration'
import {
  ExternalServiceUnavailableError
} from '../../../../../src/platform/external-service'
import {
  createFixedCnaService
  , createInMemoryRegistrationRepository
} from '../in-memory-adapters'

const INPUT = { fullName: ' Ana Pérez ', specialties: [' aura de fuego '] }
const ACCEPTED = { status: 'accepted' } as const

function setUp (answer: Parameters<typeof createFixedCnaService>[0]
  = ACCEPTED): {
  requests: ReturnType<typeof createInMemoryRegistrationRepository>
  cna: ReturnType<typeof createFixedCnaService>
  requestRegistration: ReturnType<typeof createRequestRegistration>
} {
  const requests = createInMemoryRegistrationRepository()
  const cna = createFixedCnaService(answer)
  return { requests, cna
    , requestRegistration: createRequestRegistration(requests, cna) }
}

async function expectFailure (
  promise: Promise<unknown>
  , reason: string
): Promise<void> {
  await expect(promise).rejects.toThrow(RegistrationRequestError)
  await expect(promise).rejects.toMatchObject({ reason })
}

describe('requestRegistration', function describeRequestRegistration () {
  it('sends the request to the CNA with our id and saves it as pending'
    , async function savesPending () {
      const { requests, cna, requestRegistration } = setUp()

      const created = await requestRegistration('user-1', INPUT, 'request-1')

      expect(created).toMatchObject({
        userId: 'user-1'
        , fullName: 'Ana Pérez'
        , specialties: ['aura de fuego']
        , status: 'PENDING'
        , nationalFarmerNumber: null
        , version: 0
      })
      expect(cna.submissions).toEqual([{ id: created.id
        , fullName: 'Ana Pérez', specialties: ['aura de fuego'] }])
      expect(requests.requests).toHaveLength(1)
      expect(requests.requestIds).toEqual(['request-1'])
    })

  it.each([
    ['no full name', { ...INPUT, fullName: ' ' }]
    , ['no specialty', { ...INPUT, specialties: [] }]
    , ['an empty specialty', { ...INPUT, specialties: ['fuego', ''] }]
    , ['specialties that are not a list', { ...INPUT, specialties: 'fuego' }]
  ])('rejects a request with %s without calling the CNA'
    , async function rejectsInvalid (name, input) {
      const { cna, requestRegistration } = setUp()
      await expectFailure(requestRegistration('user-1', input, null)
        , 'INVALID_REGISTRATION_REQUEST')
      expect(cna.submissions).toEqual([])
    })

  it.each([['PENDING'], ['APPROVED'], ['SUSPENDED']] as const)(
    'rejects a second request while the first is %s'
    , async function rejectsSecond (status) {
      const { requests, cna, requestRegistration } = setUp()
      const first = await requestRegistration('user-1', INPUT, null)
      requests.requests[0].status = status

      await expectFailure(requestRegistration('user-1', INPUT, null)
        , 'REGISTRATION_ALREADY_EXISTS')
      expect(cna.submissions).toHaveLength(1)
      expect(first.status).toBe('PENDING')
    })

  it('rejects a new request after a revocation'
    , async function rejectsRevoked () {
      const { requests, requestRegistration } = setUp()
      await requestRegistration('user-1', INPUT, null)
      requests.requests[0].status = 'REVOKED'
      await expectFailure(requestRegistration('user-1', INPUT, null)
        , 'REGISTRATION_REVOKED')
    })

  it.each([['OBSERVED'], ['REJECTED']] as const)(
    'accepts a new request after the first one was %s'
    , async function acceptsAfterClosed (status) {
      const { requests, requestRegistration } = setUp()
      await requestRegistration('user-1', INPUT, null)
      requests.requests[0].status = status
      await requestRegistration('user-1', INPUT, null)
      expect(requests.requests).toHaveLength(2)
    })

  it('saves nothing when the CNA rejects the request'
    , async function savesNothingOnReject () {
      const { requests, requestRegistration } = setUp({ status: 'rejected' })
      await expectFailure(requestRegistration('user-1', INPUT, null)
        , 'CNA_REJECTED')
      expect(requests.requests).toEqual([])
    })

  it('saves nothing when the CNA is down', async function savesNothingDown () {
    const { requests, requestRegistration } = setUp(
      new ExternalServiceUnavailableError('cna'))
    await expect(requestRegistration('user-1', INPUT, null))
      .rejects.toThrow(ExternalServiceUnavailableError)
    expect(requests.requests).toEqual([])
  })

  it('rejects the second of two requests that pass the check at once'
    , async function rejectsRace () {
      const { requestRegistration } = setUp()
      const results = await Promise.allSettled([
        requestRegistration('user-1', INPUT, null)
        , requestRegistration('user-1', INPUT, null)
      ])
      expect(results.map(function readStatus (result) {
        return result.status
      }).sort()).toEqual(['fulfilled', 'rejected'])
    })
})
