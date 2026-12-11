import type { ErrorRequestHandler, RequestHandler } from 'express'
import { HttpError } from './http-error'

declare module 'express-serve-static-core' {
  interface Locals {
    // Lets the request log carry the failure behind a 500.
    error?: Error
    // Set by the request logger, so modules can record it (R6, R7).
    requestId?: string
  }
}

export const notFound: RequestHandler = function notFound (
  request
  , response
  , next
) {
  next(new HttpError(404, 'NOT_FOUND'
    , `Route ${request.method} ${request.path} not found`))
}

// Every error leaves the API with the same body and without internal details
// (AGENTS.md, "Errores de la API").
export const handleError: ErrorRequestHandler = function handleError (
  error: unknown
  , request
  , response
  , next
) {
  if (response.headersSent) {
    next(error)
    return
  }
  const httpError = toHttpError(error)
  if (httpError.status >= 500) {
    response.locals.error = error instanceof Error
      ? error
      : new Error('Non-error value thrown', { cause: error })
  }
  response.status(httpError.status).json({
    error: { code: httpError.code, message: httpError.message }
  })
}

function toHttpError (error: unknown): HttpError {
  if (error instanceof HttpError) {
    return error
  }
  if (isInvalidJson(error)) {
    return new HttpError(400, 'INVALID_JSON'
      , 'The request body is not valid JSON')
  }
  return new HttpError(500, 'INTERNAL_ERROR', 'Unexpected error')
}

// express.json() marks a body it cannot parse with this type.
function isInvalidJson (error: unknown): boolean {
  return error instanceof SyntaxError
    && 'type' in error
    && error.type === 'entity.parse.failed'
}
