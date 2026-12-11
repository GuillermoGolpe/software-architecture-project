import { generateKeyPair } from './key-pair'

// Prints a new key pair as the two lines to paste in .env, named after the
// simulator given as argument (AUTH or CNA). Each machine generates its own,
// and the keys are never committed (ADR-0003, ADR-0007).
const prefix = process.argv[2] ?? ''
if (!/^[A-Z]+$/.test(prefix)) {
  throw new Error('Pass the variable prefix, for example AUTH or CNA')
}
const { privateKeyPem, publicKeyPem } = generateKeyPair()

function toBase64 (pem: string): string {
  return Buffer.from(pem).toString('base64')
}

process.stdout.write(`${prefix}_PRIVATE_KEY=${toBase64(privateKeyPem)}\n`
  + `${prefix}_PUBLIC_KEY=${toBase64(publicKeyPem)}\n`)
