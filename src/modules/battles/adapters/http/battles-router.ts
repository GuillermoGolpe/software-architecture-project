import { type Request, type RequestHandler, Router } from 'express'
import {
  type AccessControl
  , currentUser
} from '../../../../platform/http/access-control'
import { HttpError } from '../../../../platform/http/http-error'
import { requireChangesLimit } from '../../../../platform/http/query'
import { parseId } from '../../../../platform/schemas'
import { rankingOf } from '../../../scoring/index'
import {
  BattleError
  , type BattleFailure
  , type ChangeBattleStatus
  , type CreateBattle
} from '../../application/manage-battles'
import type { BattleScoring } from '../../application/ports'
import { type Battle, endsAt, type Transition } from '../../domain/battle'

export interface BattlesRouterOptions {
  createBattle: CreateBattle
  changeBattleStatus: ChangeBattleStatus
  findBattle: (id: string) => Promise<Battle | null>
  // From scoring, through src/index.ts (ADR-0014).
  scoring: BattleScoring
  access: AccessControl
}

export function createBattlesRouter (options: BattlesRouterOptions): Router {
  const router = Router()
  const onlyOrganizers = options.access.requireRole('ORGANIZER')

  router.post('/battles', onlyOrganizers
    , async function createBattle (request, response) {
      try {
        const battle = await options.createBattle(request.body
          , { actorId: currentUser(response.locals).id
            , requestId: response.locals.requestId ?? null })
        response.status(201).json(toView(battle))
      } catch (error) {
        throw toHttpError(error)
      }
    })

  // scoring does not know which battles exist, so every query finds the
  // battle first and answers 404 for one that does not.
  async function existingBattle (value: string): Promise<Battle> {
    const id = parseId(value)
    const battle = id === null ? null : await options.findBattle(id)
    if (battle === null) {
      throw toHttpError(new BattleError('BATTLE_NOT_FOUND'))
    }
    return battle
  }

  // Every query needs a login (ADR-0004). Each part of a battle is its own
  // resource (F12, feature stage-6-battle-query).
  router.get('/battles/:id', options.access.authenticated
    , async function getBattle (
      request: Request<{ id: string }>
      , response
    ) {
      response.json(toView(await existingBattle(request.params.id)))
    })

  router.get('/battles/:id/ranking', options.access.authenticated
    , async function getRanking (
      request: Request<{ id: string }>
      , response
    ) {
      const battle = await existingBattle(request.params.id)
      response.json(rankingOf(await options.scoring.battleScores(battle.id)))
    })

  router.get('/battles/:id/changes', options.access.authenticated
    , async function getChanges (
      request: Request<{ id: string }>
      , response
    ) {
      const battle = await existingBattle(request.params.id)
      const limit = requireChangesLimit(request.query.limit)
      response.json(await options.scoring.latestChanges(battle.id, limit))
    })

  router.get('/battles/:id/aura-moments', options.access.authenticated
    , async function getAuraMoments (
      request: Request<{ id: string }>
      , response
    ) {
      const battle = await existingBattle(request.params.id)
      response.json(await options.scoring.auraMomentsOf(battle.id))
    })

  for (const transition of ['start', 'finish', 'cancel'] as const) {
    router.post(`/battles/:id/${transition}`, onlyOrganizers
      , handleTransition(options.changeBattleStatus, transition))
  }

  return router
}

function handleTransition (
  changeBattleStatus: ChangeBattleStatus
  , transition: Transition
): RequestHandler<{ id: string }> {
  return async function changeStatus (request, response) {
    try {
      const battle = await changeBattleStatus(request.params.id, transition
        , { actorId: currentUser(response.locals).id
          , requestId: response.locals.requestId ?? null })
      response.json(toView(battle))
    } catch (error) {
      throw toHttpError(error)
    }
  }
}

type BattleView = Battle & { endsAt: Date }

function toView (battle: Battle): BattleView {
  return { ...battle, endsAt: endsAt(battle) }
}

// Typed by the failures, so a new reason without its answer does not compile.
const DOMAIN_ERRORS: Record<BattleFailure, readonly [number, string]> = {
  INVALID_BATTLE: [400, 'Send a modality, a startsAt date, a positive '
    + 'durationMinutes, at least 2 different participantIds and at least one '
    + 'ruleId']
  , UNKNOWN_RULES: [400, 'These rules are not in the catalog or are switched '
    + 'off']
  , REPEATED_RULE_COMBINATION: [400, 'Two of these rules have the same '
    + 'category, impact and magnitude']
  , FARMERS_NOT_ENABLED: [409, 'These participants are not licensed Farmers']
  , BATTLE_NOT_FOUND: [404, 'The battle does not exist']
  , INVALID_TRANSITION: [409, 'The battle cannot do this from its status']
  , OUTSIDE_ACTIVE_WINDOW: [409
    , 'A battle starts only between its start and its end']
}

function toHttpError (error: unknown): unknown {
  if (error instanceof BattleError) {
    const [status, message] = DOMAIN_ERRORS[error.reason]
    const ids = error.ids.length > 0 ? `: ${error.ids.join(', ')}` : ''
    return new HttpError(status, error.reason, `${message}${ids}`)
  }
  return error
}
