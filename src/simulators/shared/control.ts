import { Router } from 'express'
import { z } from 'zod'
import { integer, readVariable } from '../../platform/config'
import { HttpError } from '../../platform/http/http-error'
import type { Logger } from '../../platform/logger'

// How a simulator answers the backend, changed at runtime so the demo can
// show each failure of the external service (R3, R8). Each simulator lists
// its own modes.
export interface Behavior<Mode extends string = string> {
  mode: Mode
  delayMs: number
}

export interface Control<Mode extends string = string> {
  behavior: Behavior<Mode>
}

// The modes of the simulators that answer requests of the backend: auth and
// the CNA. The AI answers in the same call, so it lists its own.
export const REQUEST_MODES = ['success', 'reject', 'delay', 'down'
  , 'duplicate'] as const

export type RequestMode = typeof REQUEST_MODES[number]

export type RequestBehavior = Behavior<RequestMode>

export type RequestControl = Control<RequestMode>

export function parseBehavior<Mode extends string> (
  modes: readonly Mode[]
  , body: unknown
): Behavior<Mode> | null {
  return z.object({ mode: z.enum(modes), delayMs: z.int().min(0) })
    .safeParse(body).data ?? null
}

// The initial behavior comes from <prefix>_MODE and <prefix>_DELAY_MS, and
// the simulator goes back to it when it restarts.
export function loadBehavior<Mode extends string> (
  modes: readonly Mode[]
  , env: NodeJS.ProcessEnv
  , prefix: string
): Behavior<Mode> {
  return {
    mode: readVariable(env, `${prefix}_MODE`, z.enum(modes))
    , delayMs: readVariable(env, `${prefix}_DELAY_MS`, integer(0))
  }
}

// GET and PUT /control/mode. The control routes ignore the mode, so the demo
// can always change it back.
export function createControlRouter<Mode extends string> (
  modes: readonly Mode[]
  , control: Control<Mode>
  , logger: Logger
): Router {
  const router = Router()
  router.get('/control/mode', function getMode (request, response) {
    response.json(control.behavior)
  })
  router.put('/control/mode', function setMode (request, response) {
    const behavior = parseBehavior(modes, request.body)
    if (behavior === null) {
      throw new HttpError(400, 'INVALID_BEHAVIOR'
        , 'Send a valid mode and a non-negative integer delayMs')
    }
    control.behavior = behavior
    logger.info(behavior, 'Simulator mode changed')
    response.json(behavior)
  })
  return router
}
