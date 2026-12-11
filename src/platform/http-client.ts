import type { ExternalServiceName } from './external-service'

const HTTP_CLIENT_ERROR = 400
const HTTP_SERVER_ERROR = 500

// How the adapters of external services call them over HTTP (ADR-0003).
export async function postJson (
  url: string
  , body: object
  , signal: AbortSignal
): Promise<Response> {
  return await fetch(url, {
    method: 'POST'
    , headers: { 'content-type': 'application/json' }
    , body: JSON.stringify(body)
    , signal
  })
}

// A 4xx is a definitive answer of the service, not a failure to retry.
export function isClientError (response: Response): boolean {
  return response.status >= HTTP_CLIENT_ERROR
    && response.status < HTTP_SERVER_ERROR
}

// Anything else unexpected is a failure of the service, which the component
// of ADR-0003 retries.
export function serviceFailure (
  service: ExternalServiceName
  , response: Response
): Error {
  return new Error(`The ${service} service answered ${response.status}`)
}

