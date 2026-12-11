import { type Request, Router } from 'express'
import { z } from 'zod'
import {
  type AccessControl
  , currentUser
} from '../../../../platform/http/access-control'
import { HttpError } from '../../../../platform/http/http-error'
import { ID, parseId } from '../../../../platform/schemas'
import {
  type RegisterRoll
  , RollRegistrationError
  , type RollRegistrationFailure
} from '../../application/register-roll'
import {
  SecondChanceError
  , type SecondChanceFailure
  , type UseSecondChance
} from '../../application/second-chance'
import {
  type AuraRoll
  , MAX_TEXT_LENGTH
  , parseRollContent
} from '../../domain/aura-roll'

export interface AuraRollsRouterOptions {
  registerRoll: RegisterRoll
  findRoll: (rollId: string) => Promise<AuraRoll | null>
  useSecondChance: UseSecondChance
  access: AccessControl
}

export function createAuraRollsRouter (
  options: AuraRollsRouterOptions
): Router {
  const router = Router()

  // Being a Farmer is being licensed: farmers adds and removes the role with
  // the licence, so a suspended farmer gets 403 from then on (F3, ADR-0004).
  router.post('/battles/:battleId/rolls', options.access.requireRole('FARMER')
    , async function registerRoll (
      request: Request<{ battleId: string }>
      , response
    ) {
      const content = parseRollContent(request.body)
      const skillId = parseSkillId(request.body)
      if (content === null || skillId === undefined) {
        throw new HttpError(400, 'INVALID_ROLL', 'Send a description of 1 to '
          + `${MAX_TEXT_LENGTH} characters and, optionally, an evidence of up `
          + `to ${MAX_TEXT_LENGTH} and the id of a Skill`)
      }
      const idempotencyKey = parseId(request.get('Idempotency-Key'))
      if (idempotencyKey === null) {
        throw new HttpError(400, 'INVALID_IDEMPOTENCY_KEY'
          , 'Send a new UUID in the Idempotency-Key header for each roll')
      }
      const battleId = parseId(request.params.battleId)
      if (battleId === null) {
        throw toHttpError(new RollRegistrationError('BATTLE_NOT_FOUND'))
      }
      try {
        const registered = await options.registerRoll({
          roll: {
            ...content
            , battleId
            , farmerId: currentUser(response.locals).id
            , idempotencyKey
          }
          , skillId
          , requestId: response.locals.requestId ?? null
        })
        response.status(registered.status === 'created' ? 201 : 200)
          .json(registered.roll)
      } catch (error) {
        throw toHttpError(error)
      }
    })

  router.get('/rolls/:rollId', options.access.authenticated
    , async function getRoll (request: Request<{ rollId: string }>, response) {
      const rollId = parseId(request.params.rollId)
      const roll = rollId === null
        ? null
        : await options.findRoll(rollId)
      if (roll === null) {
        throw new HttpError(404, 'ROLL_NOT_FOUND', 'The roll does not exist')
      }
      response.json(roll)
    })

  // The roll goes back to the AI, so the answer is 202: its new event comes
  // later (ADR-0016).
  router.post('/rolls/:rollId/second-chance'
    , options.access.requireRole('FARMER')
    , async function useSecondChance (
      request: Request<{ rollId: string }>
      , response
    ) {
      const skillId = parseSkillId(request.body)
      if (typeof skillId !== 'string') {
        throw new HttpError(400, 'INVALID_SECOND_CHANCE'
          , 'Send the id of the Second Chance you use')
      }
      const rollId = parseId(request.params.rollId)
      if (rollId === null) {
        throw toHttpError(new SecondChanceError('ROLL_NOT_FOUND'))
      }
      try {
        const result = await options.useSecondChance({
          rollId
          , farmerId: currentUser(response.locals).id
          , skillId
          , requestId: response.locals.requestId ?? null
        })
        response.status(202).json(result)
      } catch (error) {
        throw toHttpError(error)
      }
    })

  return router
}

const SECOND_CHANCE_ERRORS: Record<SecondChanceFailure
  , readonly [number, string]> = {
  ROLL_NOT_FOUND: [404, 'The roll does not exist']
  , ROLL_WITHOUT_EVENT: [409, 'The roll has no valid Aura Event to reprocess']
  , BATTLE_NOT_FOUND: [404, 'The battle does not exist']
  , BATTLE_NOT_ACTIVE: [409, 'The battle is not in progress']
  , NOT_A_PARTICIPANT: [403, 'You do not take part in this battle']
  , SECOND_CHANCE_ALREADY_USED: [409
    , 'The roll already used its Second Chance']
  , SKILL_NOT_AVAILABLE: [409
    , 'You have no unit of that Second Chance, or it cannot be used now']
  , EVENT_ALREADY_ANNULLED: [409
    , 'A Moderator already annulled the Aura Event of the roll']
}

// Typed by the failures, so a new reason without its answer does not compile.
const DOMAIN_ERRORS: Record<RollRegistrationFailure
  , readonly [number, string]> = {
  BATTLE_NOT_FOUND: [404, 'The battle does not exist']
  , BATTLE_NOT_ACTIVE: [409, 'The battle is not in progress']
  , NOT_A_PARTICIPANT: [403, 'You do not take part in this battle']
  , IDEMPOTENCY_KEY_REUSED: [409
    , 'The Idempotency-Key was already used for another roll']
  , SKILL_NOT_AVAILABLE: [409
    , 'You have no unit of that Skill, or it cannot be used now']
}

const SKILL_ID = z.object({ skillId: ID.nullish() })

// Absent or null when no Skill is armed; undefined when it is not a UUID.
function parseSkillId (body: unknown): string | null | undefined {
  const parsed = SKILL_ID.safeParse(body)
  return parsed.success ? parsed.data.skillId ?? null : undefined
}

function toHttpError (error: unknown): unknown {
  if (error instanceof RollRegistrationError) {
    const [status, message] = DOMAIN_ERRORS[error.reason]
    return new HttpError(status, error.reason, message)
  }
  if (error instanceof SecondChanceError) {
    const [status, message] = SECOND_CHANCE_ERRORS[error.reason]
    return new HttpError(status, error.reason, message)
  }
  return error
}
