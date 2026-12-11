import { setTimeout as wait } from 'node:timers/promises'
import type { RequestHandler } from 'express'
import { HttpError } from '../../platform/http/http-error'
import type { Control } from './control'

// What a simulator answers in reject mode.
export interface Rejection {
  status: number
  code: string
  message: string
}

// Reject, delay, down and duplicate work the same in every simulator. Any
// other mode, like low-confidence, is left to the route.
export function createBehaviorMiddleware (
  control: Control
  , rejection: Rejection
): RequestHandler {
  // Requests whose response was dropped once in duplicate mode.
  const dropped = new Set<string>()

  return async function simulateBehavior (request, response, next) {
    const { mode, delayMs } = control.behavior
    if (mode === 'reject') {
      throw new HttpError(rejection.status, rejection.code, rejection.message)
    }
    if (mode === 'delay') {
      await wait(delayMs)
    }
    if (mode === 'down') {
      request.socket.destroy()
      return
    }
    if (mode === 'duplicate') {
      dropResponseTheFirstTime(dropped, request, response)
    }
    next()
  }
}

// The request is processed but its response is lost, so the client retries
// and the simulator sees the same request twice (R4).
function dropResponseTheFirstTime (
  dropped: Set<string>
  , request: Parameters<RequestHandler>[0]
  , response: Parameters<RequestHandler>[1]
): void {
  const key = [request.method, request.path, JSON.stringify(request.body)]
    .join(' ')
  if (dropped.delete(key)) {
    return
  }
  dropped.add(key)
  response.json = function dropResponse () {
    request.socket.destroy()
    return response
  }
}
