import { type Request, type Response, Router } from 'express'
import { z } from 'zod'
import {
  type AccessControl
  , currentUser
} from '../../../../platform/http/access-control'
import { HttpError } from '../../../../platform/http/http-error'
import { parseId } from '../../../../platform/schemas'
import {
  type ManageRules
  , RulesError
  , type RulesFailure
} from '../../application/manage-rules'
import type { Change } from '../../application/ports'
import {
  IMPACTS
  , MAGNITUDES
  , MAX_DESCRIPTION_LENGTH
  , MAX_NAME_LENGTH
  , MAX_RULE_VALUE
  , parseNewCategory
  , parseNewScoringRule
} from '../../domain/scoring-rule'

export interface RulesRouterOptions {
  manageRules: ManageRules
  access: AccessControl
}

type IdRequest = Request<{ id: string }>

// Only the Admin changes categories and rules (F8, R6). Any logged in user
// reads them: an Organizer picks rules for a battle and a Moderator
// classifies with the categories.
export function createRulesRouter (options: RulesRouterOptions): Router {
  const router = Router()
  const { manageRules, access } = options
  const onlyAdmins = access.requireRole('ADMIN')

  router.get('/categories', access.authenticated
    , async function listCategories (request, response) {
      response.json(await manageRules.listCategories())
    })

  router.post('/categories', onlyAdmins
    , async function createCategory (request, response) {
      const category = parseNewCategory(request.body)
      if (category === null) {
        throw new HttpError(400, 'INVALID_CATEGORY', 'Send a name of 1 to '
          + `${MAX_NAME_LENGTH} characters and a description of 1 to `
          + `${MAX_DESCRIPTION_LENGTH}`)
      }
      try {
        response.status(201).json(
          await manageRules.createCategory(category, readChange(response)))
      } catch (error) {
        throw toHttpError(error)
      }
    })

  router.delete('/categories/:id', onlyAdmins
    , async function deleteCategory (request: IdRequest, response) {
      const id = readId(request, 'CATEGORY_NOT_FOUND')
      try {
        await manageRules.deleteCategory(id, readChange(response))
      } catch (error) {
        throw toHttpError(error)
      }
      response.status(204).end()
    })

  // ?inForce=true lists only the rules an Organizer can pick.
  router.get('/scoring-rules', access.authenticated
    , async function listRules (request, response) {
      response.json(await manageRules.listRules(readInForce(request.query)))
    })

  router.post('/scoring-rules', onlyAdmins
    , async function createRule (request, response) {
      const rule = parseNewScoringRule(request.body)
      if (rule === null) {
        throw new HttpError(400, 'INVALID_SCORING_RULE', 'Send a category, '
          + `an impact (${IMPACTS.join(', ')}), a magnitude `
          + `(${MAGNITUDES.join(', ')}) and an integer value of at most `
          + `${MAX_RULE_VALUE} in absolute value, not negative for a `
          + 'positive impact and not positive for a negative one')
      }
      try {
        response.status(201).json(
          await manageRules.createRule(rule, readChange(response)))
      } catch (error) {
        throw toHttpError(error)
      }
    })

  router.post('/scoring-rules/:id/switch-off', onlyAdmins
    , async function switchOffRule (request: IdRequest, response) {
      const id = readId(request, 'SCORING_RULE_NOT_FOUND')
      try {
        response.json(
          await manageRules.switchOffRule(id, readChange(response)))
      } catch (error) {
        throw toHttpError(error)
      }
    })

  return router
}

function readChange (response: Response): Change {
  return {
    adminId: currentUser(response.locals).id
    , requestId: response.locals.requestId ?? null
  }
}

// A malformed id cannot belong to any row.
function readId (request: IdRequest, notFound: RulesFailure): string {
  const id = parseId(request.params.id)
  if (id === null) {
    throw toHttpError(new RulesError(notFound))
  }
  return id
}

const IN_FORCE = z.enum(['true', 'false'])
  .transform((value) => value === 'true')
  .optional()

function readInForce (query: Request['query']): boolean | null {
  const inForce = IN_FORCE.safeParse(query.inForce)
  if (!inForce.success) {
    throw new HttpError(400, 'INVALID_FILTER'
      , 'inForce must be true or false')
  }
  return inForce.data ?? null
}

// Typed by the failures, so a new reason without its answer does not compile.
const DOMAIN_ERRORS: Record<RulesFailure, readonly [number, string]> = {
  CATEGORY_NAME_TAKEN: [409, 'A category with that name already exists']
  , CATEGORY_NOT_FOUND: [404, 'The category does not exist']
  , CATEGORY_IN_USE: [409
    , 'A rule in force uses the category: switch the rule off first']
  , UNKNOWN_CATEGORY: [400, 'The category is not in the catalog']
  , SCORING_RULE_NOT_FOUND: [404, 'The scoring rule does not exist']
  , SCORING_RULE_IN_USE: [409, 'A battle in play uses the rule: it can be '
    + 'switched off once the battle is finished or cancelled']
}

function toHttpError (error: unknown): unknown {
  if (error instanceof RulesError) {
    const [status, message] = DOMAIN_ERRORS[error.reason]
    return new HttpError(status, error.reason, message)
  }
  return error
}
