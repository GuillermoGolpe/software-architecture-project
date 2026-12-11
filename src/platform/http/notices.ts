import express, { type RequestHandler } from 'express'
import { HttpError } from './http-error'

// What an external service reads from each outcome of its notice: null for
// a 2xx, so it stops retrying, or the error of the rejection.
export type NoticeRejections<Outcome extends string> = Record<
  Outcome
  , readonly [number, string, string] | null
>

// The route that receives the signed notices of an external service, like
// the CNA (ADR-0007) and the payment gateway (ADR-0012). The body is the
// JWT itself, and there is no user.
export function createNoticeHandlers<Outcome extends string> (
  receive: (token: string) => Promise<Outcome>
  , rejections: NoticeRejections<Outcome>
): RequestHandler[] {
  return [
    express.text({ type: 'application/jwt' })
    , async function receiveNotice (request, response) {
      const token = typeof request.body === 'string' ? request.body : ''
      const rejection = rejections[await receive(token)]
      if (rejection !== null) {
        const [status, code, message] = rejection
        throw new HttpError(status, code, message)
      }
      response.status(204).end()
    }
  ]
}
