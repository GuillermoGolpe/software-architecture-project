import { errors, importSPKI, type JWTPayload, jwtVerify } from 'jose'

// The only algorithm accepted. Taking the one the token names would allow
// alg: none, or HMAC with the public key as the secret (ADR-0003, ADR-0007).
const JWT_ALGORITHM = 'ES256'

export interface JwtVerifierOptions {
  publicKeyPem: string
  issuer: string
  audience: string
  requiredClaims: string[]
}

export type JwtVerification =
  | { status: 'valid', payload: JWTPayload }
  | { status: 'invalid' | 'expired' }

export type VerifyJwt = (token: string) => Promise<JwtVerification>

// Verifies what an external service signed with its private key: the login
// token and the CNA notices. The public key comes from the configuration, so
// verifying never calls the service.
export async function createJwtVerifier (
  options: JwtVerifierOptions
): Promise<VerifyJwt> {
  const publicKey = await importSPKI(options.publicKeyPem, JWT_ALGORITHM)
  return async function verifyJwt (token) {
    try {
      const { payload } = await jwtVerify(token, publicKey, {
        algorithms: [JWT_ALGORITHM]
        , issuer: options.issuer
        , audience: options.audience
        , requiredClaims: options.requiredClaims
      })
      return { status: 'valid', payload }
    } catch (error) {
      if (error instanceof errors.JWTExpired) {
        return { status: 'expired' }
      }
      if (error instanceof errors.JOSEError) {
        return { status: 'invalid' }
      }
      throw error
    }
  }
}

export type NoticeVerification<Notice> =
  | { status: 'valid', notice: Notice }
  | { status: 'invalid' | 'malformed' }

// Verifies the notices an external service sends with its own key, like the
// CNA (ADR-0007) and the payment gateway (ADR-0012): a valid signature, and
// the content that readNotice accepts. An expired notice is invalid: the
// service signs each retry again.
export async function createNoticeVerifier<Notice> (
  options: Omit<JwtVerifierOptions, 'requiredClaims'>
  , readNotice: (payload: JWTPayload) => Notice | null
): Promise<(token: string) => Promise<NoticeVerification<Notice>>> {
  const verifyJwt = await createJwtVerifier({
    ...options
    , requiredClaims: ['sub', 'exp']
  })
  return async function verifyNotice (token) {
    const verification = await verifyJwt(token)
    if (verification.status !== 'valid') {
      return { status: 'invalid' }
    }
    const notice = readNotice(verification.payload)
    return notice === null
      ? { status: 'malformed' }
      : { status: 'valid', notice }
  }
}
