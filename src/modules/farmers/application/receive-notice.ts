import type { Logger } from '../../../platform/logger'
import type {
  NoticeApplication
  , RegistrationRepository
  , VerifyNotice
} from './ports'

export type NoticeOutcome =
  | NoticeApplication['status']
  | 'invalid-signature'
  | 'malformed'

export type ReceiveNotice = (token: string) => Promise<NoticeOutcome>

// A duplicated or old notice changes nothing, and the caller still answers
// 2xx so the CNA stops retrying (ADR-0007, R4).
export function createReceiveNotice (
  verifyNotice: VerifyNotice
  , requests: RegistrationRepository
  , logger: Logger
): ReceiveNotice {
  return async function receiveNotice (token) {
    const verification = await verifyNotice(token)
    if (verification.status === 'invalid') {
      logger.warn({ service: 'cna', operation: 'receiveNotice'
        , outcome: 'failure' }, 'CNA notice with an invalid signature')
      return 'invalid-signature'
    }
    if (verification.status === 'malformed') {
      logger.warn({ service: 'cna', operation: 'receiveNotice'
        , outcome: 'failure' }, 'CNA notice with invalid content')
      return 'malformed'
    }
    const { notice } = verification
    const result = await requests.applyNotice(notice)
    const fields = { service: 'cna', operation: 'receiveNotice'
      , registrationRequestId: notice.registrationRequestId
      , registrationStatus: notice.status, noticeVersion: notice.version }
    if (result.status === 'applied') {
      logger.info({ ...fields, farmerId: result.userId, outcome: 'success' }
        , 'CNA notice applied')
    } else if (result.status === 'stale') {
      logger.info({ ...fields, outcome: 'success' }
        , 'CNA notice discarded: duplicated or old')
    } else if (result.status === 'not-found') {
      logger.warn({ ...fields, outcome: 'failure' }
        , 'CNA notice for an unknown request')
    } else if (result.status === 'national-farmer-number-taken') {
      logger.error({ ...fields, outcome: 'failure' }
        , 'CNA notice with a national farmer number another user has')
    } else {
      logger.error({ ...fields, outcome: 'failure' }
        , 'CNA notice that reopens a request while another one blocks')
    }
    return result.status
  }
}
