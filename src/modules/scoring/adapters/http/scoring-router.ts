import { type Request, Router } from 'express'
import type { AccessControl } from '../../../../platform/http/access-control'
import { HttpError } from '../../../../platform/http/http-error'
import { parseId } from '../../../../platform/schemas'
import type { EventStore } from '../../application/ports'

export interface ScoringRouterOptions {
  findEventOfRoll: EventStore['findEventOfRoll']
  access: AccessControl
}

// The event of a roll (F9). The ranking of a battle is in battles, which
// reads it from scoring (F12, ADR-0014).
export function createScoringRouter (options: ScoringRouterOptions): Router {
  const router = Router()

  router.get('/rolls/:rollId/event', options.access.authenticated
    , async function getEvent (request: Request<{ rollId: string }>, response) {
      const rollId = parseId(request.params.rollId)
      const event = rollId === null
        ? null
        : await options.findEventOfRoll(rollId)
      if (event === null) {
        throw new HttpError(404, 'AURA_EVENT_NOT_FOUND'
          , 'The roll has no Aura Event yet')
      }
      response.json(event)
    })

  return router
}
