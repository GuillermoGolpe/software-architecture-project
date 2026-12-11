import {
  importPKCS8
  , type JWTPayload
  , SignJWT
  , UnsecuredJWT
} from 'jose'
import {
  createTokenVerifier
} from '../../../../../../src/modules/users/adapters/auth/jwt-verifier'
import {
  generateKeyPair
} from '../../../../../../src/simulators/shared/key-pair'
import {
  AUDIENCE
  , createTestTokenIssuer
  , ISSUER
} from '../../../../simulators/auth/fixtures'

const KEYS = generateKeyPair()

function createVerifier (): ReturnType<typeof createTokenVerifier> {
  return createTokenVerifier({
    publicKeyPem: KEYS.publicKeyPem
    , issuer: ISSUER
    , audience: AUDIENCE
  })
}

// Signs a token with the test key, changing what each case needs.
async function signToken (
  change: (token: SignJWT) => SignJWT
): Promise<string> {
  const privateKey = await importPKCS8(KEYS.privateKeyPem, 'ES256')
  const token = new SignJWT().setProtectedHeader({ alg: 'ES256' })
    .setSubject('sub-1').setJti('token-1').setIssuer(ISSUER)
    .setAudience(AUDIENCE).setExpirationTime('15m')
  return await change(token).sign(privateKey)
}

describe('createTokenVerifier', function describeTokenVerifier () {
  it('accepts a token of the simulator', async function acceptsToken () {
    const issueToken = await createTestTokenIssuer(KEYS.privateKeyPem)
    const verifyToken = await createVerifier()
    expect(await verifyToken(await issueToken('sub-1'))).toEqual({
      status: 'valid'
      , subject: 'sub-1'
      , tokenId: expect.any(String) as string
      , expiresAt: expect.any(Date) as Date
    })
  })

  it('reports an expired token', async function reportsExpired () {
    const verifyToken = await createVerifier()
    const token = await signToken(function expire (draft) {
      return draft.setExpirationTime(Math.floor(Date.now() / 1000) - 60)
    })
    expect(await verifyToken(token)).toEqual({ status: 'expired' })
  })

  it.each<[string, (draft: SignJWT) => SignJWT]>([
    ['another issuer', function otherIssuer (draft) {
      return draft.setIssuer('someone-else')
    }]
    , ['another audience', function otherAudience (draft) {
      return draft.setAudience('another-app')
    }]
  ])('rejects a token for %s', async function rejectsClaims (name, change) {
    const verifyToken = await createVerifier()
    expect(await verifyToken(await signToken(change)))
      .toEqual({ status: 'invalid' })
  })

  // Signed well, but not by our authentication service: it always sends text.
  it('rejects a signed token whose claims are not text'
    , async function rejectsClaimTypes () {
      const privateKey = await importPKCS8(KEYS.privateKeyPem, 'ES256')
      // The types of jose forbid it, which is the case to check.
      const claims = { jti: 5 } as unknown as JWTPayload
      const token = await new SignJWT(claims)
        .setProtectedHeader({ alg: 'ES256' }).setSubject('sub-1')
        .setIssuer(ISSUER).setAudience(AUDIENCE).setExpirationTime('15m')
        .sign(privateKey)
      const verifyToken = await createVerifier()
      expect(await verifyToken(token)).toEqual({ status: 'invalid' })
    })

  it('rejects a token signed with another key', async function rejectsKey () {
    const issueToken = await createTestTokenIssuer(
      generateKeyPair().privateKeyPem)
    const verifyToken = await createVerifier()
    expect(await verifyToken(await issueToken('sub-1')))
      .toEqual({ status: 'invalid' })
  })

  // The attacks a fixed algorithm prevents (ADR-0003).
  it('rejects an unsigned token (alg: none)', async function rejectsNone () {
    const token = new UnsecuredJWT({ jti: 'token-1' }).setSubject('sub-1')
      .setIssuer(ISSUER).setAudience(AUDIENCE).setExpirationTime('15m')
      .encode()
    const verifyToken = await createVerifier()
    expect(await verifyToken(token)).toEqual({ status: 'invalid' })
  })

  it('rejects HMAC signed with the public key as the secret'
    , async function rejectsHmac () {
      const secret = new TextEncoder().encode(KEYS.publicKeyPem)
      const token = await new SignJWT().setProtectedHeader({ alg: 'HS256' })
        .setSubject('sub-1').setJti('token-1').setIssuer(ISSUER)
        .setAudience(AUDIENCE).setExpirationTime('15m').sign(secret)
      const verifyToken = await createVerifier()
      expect(await verifyToken(token)).toEqual({ status: 'invalid' })
    })

  it('rejects text that is not a token', async function rejectsGarbage () {
    const verifyToken = await createVerifier()
    expect(await verifyToken('not-a-token')).toEqual({ status: 'invalid' })
  })
})
