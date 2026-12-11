import { type Request, type Response, Router } from 'express'
import {
  type AccessControl
  , currentUser
} from '../../../../platform/http/access-control'
import { HttpError } from '../../../../platform/http/http-error'
import { parseId } from '../../../../platform/schemas'
import {
  type ManageSkills
  , SkillsError
  , type SkillsFailure
} from '../../application/manage-skills'
import type { Change } from '../../application/ports'
import {
  EFFECTS
  , MAX_MULTIPLIER
  , parseNewSkill
  , parseSkillChanges
} from '../../domain/skill'

export interface SkillsRouterOptions {
  manageSkills: ManageSkills
  access: AccessControl
}

type IdRequest = Request<{ id: string }>

const INVALID_SKILL_MESSAGE = 'Send a name, a description, a whole price '
  + 'from 0 to 2147483647, validFrom (and optionally validUntil, later), an '
  + `effect (${EFFECTS.join(', ')}) with its value (MULTIPLY 2 to `
  + `${MAX_MULTIPLIER}, SHIELD 1 to 100, CAP 0 or more, SECOND_CHANCE none), `
  + 'optional conditions '
  + '(category, impact, magnitude) that do not contradict the effect, and '
  + 'consumable when creating it'

// Only the Admin changes Skills (F13, R6). Any logged in user sees the
// store: the Skills enabled and in their period (ADR-0011).
export function createSkillsRouter (options: SkillsRouterOptions): Router {
  const router = Router()
  const { manageSkills, access } = options
  const onlyAdmins = access.requireRole('ADMIN')

  router.get('/skills', access.authenticated
    , async function listStore (request, response) {
      response.json(await manageSkills.listStore(new Date()))
    })

  // Every Skill, also the disabled and expired ones.
  router.get('/skills/all', onlyAdmins
    , async function listAll (request, response) {
      response.json(await manageSkills.listAll())
    })

  router.post('/skills', onlyAdmins
    , async function createSkill (request, response) {
      const skill = parseNewSkill(request.body)
      if (skill === null) {
        throw toHttpError(new SkillsError('INVALID_SKILL'))
      }
      try {
        response.status(201).json(
          await manageSkills.create(skill, readChange(response)))
      } catch (error) {
        throw toHttpError(error)
      }
    })

  router.patch('/skills/:id', onlyAdmins
    , async function updateSkill (request: IdRequest, response) {
      const id = readId(request)
      if (typeof request.body === 'object' && request.body !== null
        && 'consumable' in request.body) {
        throw new HttpError(400, 'CONSUMABLE_NOT_EDITABLE', 'Whether a Skill '
          + 'is consumable is fixed when it is created: create another Skill')
      }
      const changes = parseSkillChanges(request.body)
      if (changes === null) {
        throw toHttpError(new SkillsError('INVALID_SKILL'))
      }
      try {
        response.json(
          await manageSkills.update(id, changes, readChange(response)))
      } catch (error) {
        throw toHttpError(error)
      }
    })

  const TOGGLES = [['enable', true], ['disable', false]] as const
  for (const [path, enabled] of TOGGLES) {
    router.post(`/skills/:id/${path}`, onlyAdmins
      , async function toggleSkill (request: IdRequest, response) {
        const id = readId(request)
        try {
          response.json(
            await manageSkills.setEnabled(id, enabled, readChange(response)))
        } catch (error) {
          throw toHttpError(error)
        }
      })
  }

  return router
}

function readChange (response: Response): Change {
  return {
    adminId: currentUser(response.locals).id
    , requestId: response.locals.requestId ?? null
  }
}

// A malformed id cannot belong to any Skill.
function readId (request: IdRequest): string {
  const id = parseId(request.params.id)
  if (id === null) {
    throw toHttpError(new SkillsError('SKILL_NOT_FOUND'))
  }
  return id
}

// Typed by the failures, so a new reason without its answer does not compile.
const DOMAIN_ERRORS: Record<SkillsFailure, readonly [number, string]> = {
  SKILL_NOT_FOUND: [404, 'The Skill does not exist']
  , SKILL_NAME_TAKEN: [409, 'A Skill with that name already exists']
  , UNKNOWN_CATEGORY: [400, 'The category of the condition is not in the '
    + 'catalog']
  , INVALID_SKILL: [400, INVALID_SKILL_MESSAGE]
  , SECOND_CHANCE_NOT_EDITABLE: [400, 'A Skill cannot become a Second Chance '
    + 'or stop being one: create another Skill']
}

function toHttpError (error: unknown): unknown {
  if (error instanceof SkillsError) {
    const [status, message] = DOMAIN_ERRORS[error.reason]
    return new HttpError(status, error.reason, message)
  }
  return error
}
