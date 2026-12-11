import request from 'supertest'
import {
  createHttpCnaService
} from '../../../../src/modules/farmers/adapters/cna/http-cna-service'
import {
  createNoticeVerifier
} from '../../../../src/modules/farmers/adapters/cna/notice-verifier'
import type {
  CnaService
} from '../../../../src/modules/farmers/application/ports'
import {
  createExternalServiceClient
} from '../../../../src/platform/external-service'
import { createLogger } from '../../../../src/platform/logger'
import type { Delivery } from '../../../../src/simulators/cna/notifier'
import { captureLogs } from '../../platform/log-capture'
import { AUDIENCE, ISSUER } from '../../simulators/cna/fixtures'
import {
  type RunningCnaSimulator
  , startCnaSimulator
  , stopCnaSimulators
} from '../../simulators/cna/running-simulator'
import { listen } from '../../http-servers'
import { createFarmersApp, type FarmersApp } from './farmers-app'

const POLICY = { timeoutMs: 1000, retries: 2, retryDelayMs: 0
  , failureThreshold: 10, openMs: 1000 }

interface Scene {
  backend: FarmersApp
  simulator: RunningCnaSimulator
  requestId: string
}

// The backend and the real CNA simulator talking over HTTP: the request
// goes out, and the signed notices come back by webhook (ADR-0007).
async function setUp (delivery: Delivery): Promise<Scene> {
  const simulator = await startCnaSimulator({
    behavior: { mode: 'success', delayMs: 0 }, delivery })
  let cna: CnaService | null = null
  const backend = createFarmersApp({
    submit: function submit (submission) {
      if (cna === null) {
        throw new Error('The CNA service is not ready')
      }
      return cna.submit(submission)
    }
  }, await createNoticeVerifier({ publicKeyPem: simulator.publicKeyPem
    , issuer: ISSUER, audience: AUDIENCE }))
  const backendUrl = await listen(backend.app)
  cna = createHttpCnaService(simulator.url, `${backendUrl}/cna/notifications`
    , createExternalServiceClient('cna', POLICY
      , createLogger('silent', captureLogs().destination)))
  const created = await request(backend.app)
    .post('/farmers/registration-requests')
    .set('Authorization', 'Bearer user-1')
    .send({ fullName: 'Ana Pérez', specialties: ['aura de fuego'] })
  return { backend, simulator, requestId: (created.body as { id: string }).id }
}

async function decide (scene: Scene, status: string): Promise<void> {
  await request(scene.simulator.url)
    .put(`/control/registration-requests/${scene.requestId}/status`)
    .send({ status })
  await scene.simulator.notifier.whenIdle()
}

describe('CNA notices end to end', function describeNotices () {
  afterAll(stopCnaSimulators)

  it('approves, suspends and lifts the suspension, with the Farmer role'
    , async function followsLicence () {
      const scene = await setUp('normal')
      const { requests } = scene.backend

      await decide(scene, 'APPROVED')
      expect(requests.farmers.has('user-1')).toBe(true)
      expect(requests.requests[0].nationalFarmerNumber).toMatch(/^NNF-/)
      await decide(scene, 'SUSPENDED')
      expect(requests.farmers.has('user-1')).toBe(false)
      await decide(scene, 'APPROVED')
      expect(requests.farmers.has('user-1')).toBe(true)
      expect(requests.requests[0]).toMatchObject({ status: 'APPROVED'
        , version: 4 })
    })

  it('applies a duplicated notice once (R4)', async function appliesOnce () {
    const scene = await setUp('duplicate')
    const applied: string[] = []
    const { requests } = scene.backend
    const applyNotice = requests.applyNotice
    requests.applyNotice = async function recordApplied (notice) {
      const result = await applyNotice(notice)
      applied.push(result.status)
      return result
    }

    await decide(scene, 'APPROVED')

    expect(applied).toEqual(['applied', 'stale'])
  })

  it('ends suspended when the approval arrives after the suspension (R4)'
    , async function discardsOld () {
      const scene = await setUp('out-of-order')

      await decide(scene, 'APPROVED')
      await decide(scene, 'SUSPENDED')

      expect(scene.backend.requests.requests[0]).toMatchObject({
        status: 'SUSPENDED', version: 3 })
      expect(scene.backend.requests.requests[0].nationalFarmerNumber)
        .toMatch(/^NNF-/)
      expect(scene.backend.requests.farmers.has('user-1')).toBe(false)
    })
})
