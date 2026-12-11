import {
  createRegistry
  , type Registry
  , type Status
} from '../../../../src/simulators/cna/registry'
import { SUBMISSION } from './fixtures'

function decide (registry: Registry, ...statuses: Status[]): void {
  for (const status of statuses) {
    registry.changeStatus(SUBMISSION.id, status)
  }
}

describe('CNA registry', function describeRegistry () {
  it('creates a pending request at version 1', function createsPending () {
    const { request, created } = createRegistry().submit(SUBMISSION)
    expect(created).toBe(true)
    expect(request).toEqual({
      ...SUBMISSION
      , status: 'PENDING'
      , nationalFarmerNumber: null
      , version: 1
    })
  })

  it('returns the same request when the backend submits it again'
    , function findsRetriedSubmission () {
      const registry = createRegistry()
      registry.submit(SUBMISSION)
      decide(registry, 'APPROVED')

      const { request, created } = registry.submit(SUBMISSION)

      expect(created).toBe(false)
      expect(request).toMatchObject({ status: 'APPROVED', version: 2 })
    })

  it('issues the NNF on approval and keeps it while suspended and lifted'
    , function keepsNationalFarmerNumber () {
      const registry = createRegistry()
      registry.submit(SUBMISSION)
      decide(registry, 'APPROVED')
      const issued = registry.find(SUBMISSION.id)?.nationalFarmerNumber
      decide(registry, 'SUSPENDED', 'APPROVED')

      expect(issued).toMatch(/^NNF-[0-9A-F]{12}$/)
      expect(registry.find(SUBMISSION.id)).toMatchObject({
        status: 'APPROVED'
        , nationalFarmerNumber: issued
        , version: 4
      })
    })

  it('issues numbers that a restarted simulator does not repeat'
    , function issuesUniqueNumbers () {
      const numbers = new Set<string | null | undefined>()
      for (let restart = 0; restart < 20; restart++) {
        const registry = createRegistry()
        registry.submit(SUBMISSION)
        decide(registry, 'APPROVED')
        numbers.add(registry.find(SUBMISSION.id)?.nationalFarmerNumber)
      }
      expect(numbers.size).toBe(20)
    })

  it.each<[string, Status[], Status]>([
    ['suspends a pending request', [], 'SUSPENDED']
    , ['approves an approved request again', ['APPROVED'], 'APPROVED']
    , ['observes an approved request', ['APPROVED'], 'OBSERVED']
    , ['reopens a rejected request', ['REJECTED'], 'APPROVED']
    , ['lifts a revocation', ['APPROVED', 'REVOKED'], 'APPROVED']
  ])('refuses a transition that %s', function refusesTransition (
    name
    , before
    , status
  ) {
    const registry = createRegistry()
    registry.submit(SUBMISSION)
    decide(registry, ...before)

    expect(registry.changeStatus(SUBMISSION.id, status))
      .toEqual({ status: 'invalid-transition' })
  })

  it('reports an unknown request', function reportsUnknown () {
    expect(createRegistry().changeStatus('missing', 'APPROVED'))
      .toEqual({ status: 'not-found' })
    expect(createRegistry().find('missing')).toBeNull()
  })
})
