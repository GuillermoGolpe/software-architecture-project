import type { JWTPayload } from 'jose'
import { z } from 'zod'
import { createNoticeVerifier } from '../../../../platform/jwt'
import { ID } from '../../../../platform/schemas'
import type {
  PaymentNotice
  , VerifyPaymentNotice
} from '../../application/ports'
import { PAYMENT_STATE } from '../../domain/purchase'

export interface PaymentNoticeVerifierOptions {
  publicKeyPem: string
  issuer: string
  audience: string
}

// The same verification as the CNA notices, with the gateway's public key
// (ADR-0012).
export async function createPaymentNoticeVerifier (
  options: PaymentNoticeVerifierOptions
): Promise<VerifyPaymentNotice> {
  return await createNoticeVerifier(options, readNotice)
}

// The full state of the payment and its version, for our purchase id.
const PAYMENT_NOTICE = z.object({ sub: ID, ...PAYMENT_STATE.shape })
  .transform(({ sub, status, version }) => ({ purchaseId: sub
    , payment: { status, version } }))

function readNotice (payload: JWTPayload): PaymentNotice | null {
  return PAYMENT_NOTICE.safeParse(payload).data ?? null
}
