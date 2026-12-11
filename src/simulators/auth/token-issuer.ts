import {
  createJwtSigner
  , type JwtSignerOptions
} from '../shared/jwt-signer'

export type IssueToken = (sub: string) => Promise<string>

// The token carries no roles: the backend reads them from its own database
// on every request (ADR-0003).
export function createTokenIssuer (
  options: JwtSignerOptions
): Promise<IssueToken> {
  return createJwtSigner(options)
}
