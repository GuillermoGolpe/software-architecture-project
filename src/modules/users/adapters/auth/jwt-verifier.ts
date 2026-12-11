import { z } from 'zod'
import { createJwtVerifier } from '../../../../platform/jwt'
import type { VerifyToken } from '../../application/ports'

export interface TokenVerifierOptions {
  publicKeyPem: string
  issuer: string
  audience: string
}

// The claims of a login token that the backend uses.
const CLAIMS = z.object({ sub: z.string(), jti: z.string(), exp: z.number() })

export async function createTokenVerifier (
  options: TokenVerifierOptions
): Promise<VerifyToken> {
  const verifyJwt = await createJwtVerifier({
    ...options
    , requiredClaims: ['sub', 'jti', 'exp']
  })
  return async function verifyToken (token) {
    const verification = await verifyJwt(token)
    if (verification.status !== 'valid') {
      return verification
    }
    const claims = CLAIMS.safeParse(verification.payload).data
    if (claims === undefined) {
      return { status: 'invalid' }
    }
    return {
      status: 'valid'
      , subject: claims.sub
      , tokenId: claims.jti
      , expiresAt: new Date(claims.exp * 1000)
    }
  }
}
