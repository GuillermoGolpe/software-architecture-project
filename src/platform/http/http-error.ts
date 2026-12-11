// The one error the API turns into a response (AGENTS.md, "Errores de la
// API"). Each module translates its domain errors into it.
export class HttpError extends Error {
  readonly status: number
  readonly code: string

  // The cause, when given, reaches the log of the request, not the answer.
  constructor (
    status: number
    , code: string
    , message: string
    , options?: ErrorOptions
  ) {
    super(message, options)
    this.name = 'HttpError'
    this.status = status
    this.code = code
  }
}
