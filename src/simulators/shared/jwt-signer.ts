import { randomUUID } from 'node:crypto'
import { importPKCS8, type JWTPayload, SignJWT } from 'jose'

// The backend accepts only this algorithm (ADR-0003, ADR-0007).
export const SIGNING_ALGORITHM = 'ES256'

export interface JwtSignerOptions {
  privateKeyPem: string
  issuer: string
  audience: string
  ttlSeconds: number
}

export type SignJwt = (subject: string, claims?: JWTPayload) => Promise<string>

// Signs what an external service sends the backend: the login token and the
// CNA notices. Each JWT gets its own id.
export async function createJwtSigner (
  options: JwtSignerOptions
): Promise<SignJwt> {
  const privateKey = await importPKCS8(options.privateKeyPem
    , SIGNING_ALGORITHM)
  return function signJwt (subject, claims = {}) {
    return new SignJWT(claims)
      .setProtectedHeader({ alg: SIGNING_ALGORITHM })
      .setSubject(subject)
      .setJti(randomUUID())
      .setIssuer(options.issuer)
      .setAudience(options.audience)
      .setIssuedAt()
      .setExpirationTime(`${options.ttlSeconds}s`)
      .sign(privateKey)
  }
}
