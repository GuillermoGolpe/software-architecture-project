import { randomUUID } from 'node:crypto'

export const STATUSES = ['PENDING', 'APPROVED', 'OBSERVED', 'REJECTED'
  , 'SUSPENDED', 'REVOKED'] as const

export type Status = typeof STATUSES[number]

// What the CNA decides from each status. Approving a suspended request lifts
// the suspension (ADR-0007).
const NEXT_STATUSES: Record<Status, readonly Status[]> = {
  PENDING: ['APPROVED', 'OBSERVED', 'REJECTED']
  , APPROVED: ['SUSPENDED', 'REVOKED']
  , SUSPENDED: ['APPROVED', 'REVOKED']
  , OBSERVED: []
  , REJECTED: []
  , REVOKED: []
}

export interface Submission {
  id: string
  fullName: string
  specialties: string[]
  callbackUrl: string
}

// The full state the CNA notifies, never a change, so a skipped version
// loses nothing (ADR-0007).
export interface RegistrationRequest extends Submission {
  status: Status
  nationalFarmerNumber: string | null
  version: number
}

export type StatusChange =
  | { status: 'changed', request: RegistrationRequest }
  | { status: 'not-found' }
  | { status: 'invalid-transition' }

export interface Registry {
  submit: (submission: Submission) => {
    request: RegistrationRequest
    created: boolean
  }
  find: (id: string) => RegistrationRequest | null
  changeStatus: (id: string, status: Status) => StatusChange
}

// Random, so a restarted simulator never issues a number the backend
// already gave another user.
function issueNationalFarmerNumber (): string {
  return `NNF-${randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase()}`
}

// Kept in memory: restarting the simulator forgets its requests.
export function createRegistry (): Registry {
  const requests = new Map<string, RegistrationRequest>()

  return {
    // The backend sends its own id, so a retried submission finds the
    // request it already created (R4).
    submit: function submit (submission) {
      const existing = requests.get(submission.id)
      if (existing !== undefined) {
        return { request: { ...existing }, created: false }
      }
      const request: RegistrationRequest = {
        ...submission
        , specialties: [...submission.specialties]
        , status: 'PENDING'
        , nationalFarmerNumber: null
        , version: 1
      }
      requests.set(request.id, request)
      return { request: { ...request }, created: true }
    }
    , find: function find (id) {
      const request = requests.get(id)
      return request === undefined ? null : { ...request }
    }
    , changeStatus: function changeStatus (id, status) {
      const request = requests.get(id)
      if (request === undefined) {
        return { status: 'not-found' }
      }
      if (!NEXT_STATUSES[request.status].includes(status)) {
        return { status: 'invalid-transition' }
      }
      request.status = status
      request.version++
      if (status === 'APPROVED' && request.nationalFarmerNumber === null) {
        request.nationalFarmerNumber = issueNationalFarmerNumber()
      }
      return { status: 'changed', request: { ...request } }
    }
  }
}
