import express from 'express'
import { importSPKI, jwtVerify } from 'jose'
import { createLogger } from '../../../../src/platform/logger'
import type { Submission } from '../../../../src/simulators/cna/registry'
import {
  createJwtSigner
  , SIGNING_ALGORITHM
  , type SignJwt
} from '../../../../src/simulators/shared/jwt-signer'
import { generateKeyPair } from '../../../../src/simulators/shared/key-pair'
import { captureLogs, type LogCapture } from '../../platform/log-capture'
import { closeServers, listen } from '../../http-servers'

export const ISSUER = 'test-cna'
export const AUDIENCE = 'test-backend'

export const SUBMISSION: Submission = {
  id: 'request-1'
  , fullName: 'Ana Pérez'
  , specialties: ['aura de fuego']
  , callbackUrl: 'http://localhost:1/cna/notifications'
}

export interface Signing {
  sign: SignJwt
  readNotice: (token: string) => Promise<Record<string, unknown>>
}

// A signer and a reader with the same key pair, as the CNA and the backend
// would have (ADR-0007).
export async function createSigning (): Promise<Signing> {
  const keys = generateKeyPair()
  const sign = await createJwtSigner({
    privateKeyPem: keys.privateKeyPem
    , issuer: ISSUER
    , audience: AUDIENCE
    , ttlSeconds: 60
  })
  const publicKey = await importSPKI(keys.publicKeyPem, SIGNING_ALGORITHM)
  return {
    sign
    , readNotice: async function readNotice (token) {
      const { payload } = await jwtVerify(token, publicKey, {
        algorithms: [SIGNING_ALGORITHM]
        , issuer: ISSUER
        , audience: AUDIENCE
      })
      return payload
    }
  }
}

export function capturingLogger (): {
  logger: ReturnType<typeof createLogger>
  logs: LogCapture
} {
  const logs = captureLogs()
  return { logger: createLogger('info', logs.destination), logs }
}

export interface Backend {
  url: string
  tokens: string[]
  // The statuses it answers, in order. After the last one it answers 204.
  answers: number[]
}

// Plays the backend endpoint that receives the notices.
export async function startBackend (answers: number[] = []): Promise<Backend> {
  const backend: Backend = { url: '', tokens: [], answers }
  const app = express()
  app.post('/cna/notifications', express.text({ type: 'application/jwt' })
    , function receive (request, response) {
      backend.tokens.push(String(request.body))
      response.status(backend.answers.shift() ?? 204).end()
    })
  backend.url = `${await listen(app)}/cna/notifications`
  return backend
}

export const stopBackends = closeServers
