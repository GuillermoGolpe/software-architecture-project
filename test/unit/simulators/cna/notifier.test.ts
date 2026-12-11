import {
  createNotifier
  , type Delivery
  , type Notifier
} from '../../../../src/simulators/cna/notifier'
import type {
  RegistrationRequest
  , Status
} from '../../../../src/simulators/cna/registry'
import {
  type Backend
  , createSigning
  , type Signing
  , capturingLogger
  , startBackend
  , stopBackends
  , SUBMISSION
} from './fixtures'

const RETRIES = 2

function noticeOf (
  backend: Backend
  , status: Status
  , version: number
): RegistrationRequest {
  return {
    ...SUBMISSION
    , callbackUrl: backend.url
    , status
    , nationalFarmerNumber: status === 'PENDING' ? null : 'NNF-000001'
    , version
  }
}

async function setUp (delivery: Delivery, answers: number[] = []): Promise<{
  backend: Backend
  notifier: Notifier
  signing: Signing
  logs: ReturnType<typeof capturingLogger>['logs']
}> {
  const backend = await startBackend(answers)
  const signing = await createSigning()
  const { logger, logs } = capturingLogger()
  const notifier = createNotifier({
    sign: signing.sign
    , logger
    , control: { delivery }
    , retries: RETRIES
    , retryDelayMs: 0
    , timeoutMs: 1000
  })
  return { backend, notifier, signing, logs }
}

async function receivedVersions (
  backend: Backend
  , signing: Signing
): Promise<unknown[]> {
  const notices = await Promise.all(backend.tokens.map(signing.readNotice))
  return notices.map(function readVersion (notice) {
    return notice.version
  })
}

describe('CNA notifier', function describeNotifier () {
  afterAll(stopBackends)

  it('sends the full state as a JWT the CNA public key verifies'
    , async function sendsSignedState () {
      const { backend, notifier, signing } = await setUp('normal')

      notifier.notify(noticeOf(backend, 'APPROVED', 2))
      await notifier.whenIdle()

      expect(backend.tokens).toHaveLength(1)
      expect(await signing.readNotice(backend.tokens[0])).toMatchObject({
        sub: SUBMISSION.id
        , status: 'APPROVED'
        , nationalFarmerNumber: 'NNF-000001'
        , version: 2
      })
    })

  it('sends each notice twice in duplicate mode', async function duplicates () {
    const { backend, notifier, signing } = await setUp('duplicate')

    notifier.notify(noticeOf(backend, 'APPROVED', 2))
    await notifier.whenIdle()

    expect(await receivedVersions(backend, signing)).toEqual([2, 2])
  })

  it('delivers a held notice after the next one in out-of-order mode'
    , async function reorders () {
      const { backend, notifier, signing } = await setUp('out-of-order')

      notifier.notify(noticeOf(backend, 'APPROVED', 2))
      await notifier.whenIdle()
      expect(backend.tokens).toHaveLength(0)
      notifier.notify(noticeOf(backend, 'SUSPENDED', 3))
      await notifier.whenIdle()

      expect(await receivedVersions(backend, signing)).toEqual([3, 2])
    })

  it('retries a notice the backend does not confirm'
    , async function retries () {
      const { backend, notifier, logs } = await setUp('normal', [500])

      notifier.notify(noticeOf(backend, 'APPROVED', 2))
      await notifier.whenIdle()

      expect(backend.tokens).toHaveLength(2)
      expect(logs.lines).toContainEqual(expect.objectContaining({
        msg: 'CNA notice delivered', attempts: 2
      }))
    })

  it('gives the notice up after a limited number of retries'
    , async function givesUp () {
      const { backend, notifier, logs } = await setUp('normal'
        , [404, 404, 404, 404])

      notifier.notify(noticeOf(backend, 'APPROVED', 2))
      await notifier.whenIdle()

      expect(backend.tokens).toHaveLength(RETRIES + 1)
      expect(logs.lines).toContainEqual(expect.objectContaining({
        level: 'warn', msg: 'CNA notice given up', attempts: RETRIES + 1
      }))
    })

  it('retries when the backend is down', async function retriesWhenDown () {
    const { notifier, logs } = await setUp('normal')

    notifier.notify({
      ...SUBMISSION
      , status: 'APPROVED'
      , nationalFarmerNumber: 'NNF-000001'
      , version: 2
    })
    await notifier.whenIdle()

    expect(logs.lines.filter(function isUnreached (line) {
      return line.msg === 'CNA notice did not reach the backend'
    })).toHaveLength(RETRIES + 1)
  })
})
