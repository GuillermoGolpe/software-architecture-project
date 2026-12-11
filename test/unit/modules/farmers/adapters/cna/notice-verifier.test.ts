import {
  createNoticeVerifier
} from '../../../../../../src/modules/farmers/adapters/cna/notice-verifier'
import {
  createJwtSigner
  , type SignJwt
} from '../../../../../../src/simulators/shared/jwt-signer'
import {
  generateKeyPair
} from '../../../../../../src/simulators/shared/key-pair'

const ISSUER = 'cna'
const AUDIENCE = 'backend'
const APPROVED = { status: 'APPROVED', nationalFarmerNumber: 'NNF-000001'
  , version: 2 }

async function setUp (ttlSeconds = 60): Promise<{
  sign: SignJwt
  verify: Awaited<ReturnType<typeof createNoticeVerifier>>
  otherSign: SignJwt
}> {
  const keys = generateKeyPair()
  const signerOptions = { issuer: ISSUER, audience: AUDIENCE, ttlSeconds }
  return {
    sign: await createJwtSigner({ ...signerOptions
      , privateKeyPem: keys.privateKeyPem })
    , otherSign: await createJwtSigner({ ...signerOptions
      , privateKeyPem: generateKeyPair().privateKeyPem })
    , verify: await createNoticeVerifier({ publicKeyPem: keys.publicKeyPem
      , issuer: ISSUER, audience: AUDIENCE })
  }
}

describe('createNoticeVerifier', function describeNoticeVerifier () {
  it('reads the full state of a notice the CNA signed'
    , async function readsNotice () {
      const { sign, verify } = await setUp()
      expect(await verify(await sign('request-1', APPROVED))).toEqual({
        status: 'valid'
        , notice: { registrationRequestId: 'request-1', ...APPROVED }
      })
    })

  it('rejects a notice signed with another key'
    , async function rejectsOtherKey () {
      const { otherSign, verify } = await setUp()
      expect(await verify(await otherSign('request-1', APPROVED)))
        .toEqual({ status: 'invalid' })
    })

  it('rejects an expired notice', async function rejectsExpired () {
    const { sign, verify } = await setUp(-1)
    expect(await verify(await sign('request-1', APPROVED)))
      .toEqual({ status: 'invalid' })
  })

  it('rejects something that is not a JWT', async function rejectsGarbage () {
    const { verify } = await setUp()
    expect(await verify('not-a-jwt')).toEqual({ status: 'invalid' })
  })

  it.each([
    ['an unknown status', { ...APPROVED, status: 'PROMOTED' }]
    , ['no version', { ...APPROVED, version: undefined }]
    , ['a version zero', { ...APPROVED, version: 0 }]
    , ['a version too big for the database'
      , { ...APPROVED, version: 3_000_000_000 }]
    , ['an approval without NNF', { ...APPROVED, nationalFarmerNumber: null }]
  ])('marks as malformed a notice with %s'
    , async function rejectsMalformed (name, claims) {
      const { sign, verify } = await setUp()
      expect(await verify(await sign('request-1', claims)))
        .toEqual({ status: 'malformed' })
    })
})
