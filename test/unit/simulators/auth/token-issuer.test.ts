import { decodeProtectedHeader, importSPKI, jwtVerify } from 'jose'
import { generateKeyPair } from '../../../../src/simulators/shared/key-pair'
import {
  SIGNING_ALGORITHM as TOKEN_ALGORITHM
} from '../../../../src/simulators/shared/jwt-signer'
import {
  AUDIENCE
  , createTestTokenIssuer
  , ISSUER
  , TTL_SECONDS
} from './fixtures'

describe('createTokenIssuer', function describeTokenIssuer () {
  it('signs a token the public key verifies, with the claims of ADR-0003'
    , async function signsVerifiableToken () {
      const keys = generateKeyPair()
      const issueToken = await createTestTokenIssuer(keys.privateKeyPem)

      const token = await issueToken('account-1')

      const publicKey = await importSPKI(keys.publicKeyPem, TOKEN_ALGORITHM)
      const { payload } = await jwtVerify(token, publicKey, {
        algorithms: [TOKEN_ALGORITHM]
        , issuer: ISSUER
        , audience: AUDIENCE
      })
      expect(decodeProtectedHeader(token).alg).toBe('ES256')
      expect(payload).toEqual({
        sub: 'account-1'
        , jti: expect.any(String) as string
        , iss: ISSUER
        , aud: AUDIENCE
        , iat: expect.any(Number) as number
        , exp: expect.any(Number) as number
      })
      expect(Number(payload.exp) - Number(payload.iat)).toBe(TTL_SECONDS)
    })

  it('gives each token its own id', async function givesUniqueIds () {
    const keys = generateKeyPair()
    const issueToken = await createTestTokenIssuer(keys.privateKeyPem)
    const publicKey = await importSPKI(keys.publicKeyPem, TOKEN_ALGORITHM)

    const tokens = await Promise.all([issueToken('a'), issueToken('a')])
    const ids = await Promise.all(tokens.map(async function readJti (token) {
      return (await jwtVerify(token, publicKey)).payload.jti
    }))
    expect(ids[0]).not.toBe(ids[1])
  })
})
