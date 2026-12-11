import { randomUUID } from 'node:crypto'
import {
  BLOCKING_STATUSES
  , parseRegistration
  , type RegistrationRequest
} from '../domain/registration-request'
import type { CnaService, RegistrationRepository } from './ports'

export type RegistrationRequestFailure =
  | 'INVALID_REGISTRATION_REQUEST'
  | 'REGISTRATION_ALREADY_EXISTS'
  | 'REGISTRATION_REVOKED'
  | 'CNA_REJECTED'

export class RegistrationRequestError extends Error {
  readonly reason: RegistrationRequestFailure

  constructor (reason: RegistrationRequestFailure) {
    super(`Registration request failed: ${reason}`)
    this.name = 'RegistrationRequestError'
    this.reason = reason
  }
}

export type RequestRegistration = (
  userId: string
  // The body of the request, checked here.
  , input: unknown
  , requestId: string | null
) => Promise<RegistrationRequest>

// The CNA is called before saving, so no transaction stays open during its
// retries, and with the CNA down nothing is saved (ADR-0007).
export function createRequestRegistration (
  requests: RegistrationRepository
  , cna: CnaService
): RequestRegistration {
  async function checkNoBlockingRequest (userId: string): Promise<void> {
    const latest = await requests.findLatest(userId)
    if (latest?.status === 'REVOKED') {
      throw new RegistrationRequestError('REGISTRATION_REVOKED')
    }
    if (latest !== null && BLOCKING_STATUSES.includes(latest.status)) {
      throw new RegistrationRequestError('REGISTRATION_ALREADY_EXISTS')
    }
  }

  return async function requestRegistration (userId, input, requestId) {
    const registration = parseRegistration(input)
    if (registration === null) {
      throw new RegistrationRequestError('INVALID_REGISTRATION_REQUEST')
    }
    const { fullName, specialties } = registration
    await checkNoBlockingRequest(userId)
    const id = randomUUID()
    const answer = await cna.submit({ id, fullName, specialties })
    if (answer.status === 'rejected') {
      throw new RegistrationRequestError('CNA_REJECTED')
    }
    // Version 0 means no notice applied yet, so every CNA notice is newer,
    // even one decided between a submission and its retry.
    const request: RegistrationRequest = {
      id
      , userId
      , fullName
      , specialties
      , status: 'PENDING'
      , nationalFarmerNumber: null
      , version: 0
    }
    // Two requests at once both pass the check: the unique index stops the
    // second one, and the CNA keeps a request we do not (ADR-0007).
    if (await requests.create(request, requestId) === 'already-exists') {
      throw new RegistrationRequestError('REGISTRATION_ALREADY_EXISTS')
    }
    return request
  }
}
