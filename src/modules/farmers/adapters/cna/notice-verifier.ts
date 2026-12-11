import type { JWTPayload } from 'jose'
import {
  createNoticeVerifier as createVerifier
} from '../../../../platform/jwt'
import type { VerifyNotice } from '../../application/ports'
import { type Notice, NOTICE } from '../../domain/registration-request'

export interface NoticeVerifierOptions {
  publicKeyPem: string
  issuer: string
  audience: string
}

// The same verification as the login token, with the CNA public key
// (ADR-0007).
export async function createNoticeVerifier (
  options: NoticeVerifierOptions
): Promise<VerifyNotice> {
  return await createVerifier(options, readNotice)
}

function readNotice (payload: JWTPayload): Notice | null {
  return NOTICE.safeParse(payload).data ?? null
}
