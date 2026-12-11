import { randomUUID } from 'node:crypto'
import {
  createPaymentNoticeVerifier
} from
  '../../../../../../src/modules/skills/adapters/payments/notice-verifier'
import {
  createJwtSigner
  , type SignJwt
} from '../../../../../../src/simulators/shared/jwt-signer'
import {
  generateKeyPair
} from '../../../../../../src/simulators/shared/key-pair'

const ISSUER = 'gateway'
const AUDIENCE = 'backend'
const APPROVED = { status: 'APPROVED', version: 2 }

async function setUp (): Promise<{
  sign: SignJwt
  otherSign: SignJwt
  verify: Awaited<ReturnType<typeof createPaymentNoticeVerifier>>
}> {
  const keys = generateKeyPair()
  const signerOptions = { issuer: ISSUER, audience: AUDIENCE, ttlSeconds: 60 }
  return {
    sign: await createJwtSigner({ ...signerOptions
      , privateKeyPem: keys.privateKeyPem })
    , otherSign: await createJwtSigner({ ...signerOptions
      , privateKeyPem: generateKeyPair().privateKeyPem })
    , verify: await createPaymentNoticeVerifier({
      publicKeyPem: keys.publicKeyPem, issuer: ISSUER, audience: AUDIENCE })
  }
}

describe('createPaymentNoticeVerifier', function describeVerifier () {
  it('reads the state of a payment the gateway signed'
    , async function readsNotice () {
      const { sign, verify } = await setUp()
      const purchaseId = randomUUID()

      expect(await verify(await sign(purchaseId.toUpperCase(), APPROVED)))
        .toEqual({ status: 'valid'
          , notice: { purchaseId, payment: APPROVED } })
    })

  it('rejects a notice signed with another key (R6)'
    , async function rejectsOtherKey () {
      const { otherSign, verify } = await setUp()

      expect(await verify(await otherSign(randomUUID(), APPROVED)))
        .toEqual({ status: 'invalid' })
    })

  it.each([
    ['a subject that is not a purchase id', 'purchase-1', APPROVED]
    , ['an unknown status', randomUUID(), { ...APPROVED, status: 'PAID' }]
    , ['no version', randomUUID(), { status: 'APPROVED' }]
    , ['a version too big for the database', randomUUID()
      , { ...APPROVED, version: 3_000_000_000 }]
  ])('rejects a signed notice with %s', async function rejectsMalformed (
    name
    , subject
    , claims
  ) {
    const { sign, verify } = await setUp()

    expect(await verify(await sign(subject, claims)))
      .toEqual({ status: 'malformed' })
  })
})
