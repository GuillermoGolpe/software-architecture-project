import { generateKeyPairSync } from 'node:crypto'

export interface KeyPair {
  privateKeyPem: string
  publicKeyPem: string
}

// A P-256 pair, the curve of the ES256 algorithm the tokens and the CNA
// notices use (ADR-0003, ADR-0007).
export function generateKeyPair (): KeyPair {
  const { privateKey, publicKey } = generateKeyPairSync('ec', {
    namedCurve: 'P-256'
    , privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
    , publicKeyEncoding: { type: 'spki', format: 'pem' }
  })
  return { privateKeyPem: privateKey, publicKeyPem: publicKey }
}
