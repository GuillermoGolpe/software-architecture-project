import { type Express, Router } from 'express'
import { z } from 'zod'
import { HttpError } from '../../platform/http/http-error'
import type { Logger } from '../../platform/logger'
import { createSimulatorApp } from '../shared/app'
import { createBehaviorMiddleware } from '../shared/behavior'
import { type RequestControl, REQUEST_MODES } from '../shared/control'
import type { AccountStore } from './accounts'
import type { IssueToken } from './token-issuer'

export interface AuthSimulatorOptions {
  logger: Logger
  accounts: AccountStore
  issueToken: IssueToken
  control: RequestControl
}

export function createAuthSimulatorApp (
  options: AuthSimulatorOptions
): Express {
  return createSimulatorApp({
    logger: options.logger
    , modes: REQUEST_MODES
    , control: options.control
    , routers: [createAuthRouter(options)]
  })
}

function createAuthRouter (options: AuthSimulatorOptions): Router {
  const router = Router()
  const simulate = createBehaviorMiddleware(options.control, {
    status: 401
    , code: 'AUTH_REJECTED'
    , message: 'The authentication service rejected the request'
  })

  router.post('/accounts', simulate, async function register (
    request
    , response
  ) {
    const { email, password } = readCredentials(request.body)
    const result = await options.accounts.register(email, password)
    if (result.status === 'conflict') {
      throw new HttpError(409, 'EMAIL_ALREADY_REGISTERED'
        , 'The email is registered with another password')
    }
    response.status(result.status === 'created' ? 201 : 200)
      .json({ sub: result.sub })
  })

  router.post('/sessions', simulate, async function login (
    request
    , response
  ) {
    const { email, password } = readCredentials(request.body)
    const sub = await options.accounts.authenticate(email, password)
    if (sub === null) {
      throw new HttpError(401, 'INVALID_CREDENTIALS'
        , 'The email or the password is wrong')
    }
    response.json({ token: await options.issueToken(sub) })
  })

  return router
}

const CREDENTIALS = z.object({
  email: z.string().includes('@')
  , password: z.string().min(1)
})

function readCredentials (body: unknown): z.infer<typeof CREDENTIALS> {
  const credentials = CREDENTIALS.safeParse(body).data
  if (credentials === undefined) {
    throw new HttpError(400, 'INVALID_CREDENTIALS_FORMAT'
      , 'Send an email and a non-empty password')
  }
  return credentials
}
