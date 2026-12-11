import { loadAuthSimulatorConfig } from '../../../../src/simulators/auth/config'

const PEM = '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n'

function validEnv (): NodeJS.ProcessEnv {
  return {
    AUTH_SIMULATOR_PORT: '3001'
    , LOG_LEVEL: 'info'
    , AUTH_PRIVATE_KEY: Buffer.from(PEM).toString('base64')
    , AUTH_ISSUER: 'issuer'
    , AUTH_AUDIENCE: 'audience'
    , AUTH_TOKEN_TTL_SECONDS: '900'
    , AUTH_SIMULATOR_ACCOUNTS_FILE: 'data/auth-accounts.json'
    , AUTH_SIMULATOR_MODE: 'delay'
    , AUTH_SIMULATOR_DELAY_MS: '5000'
  }
}

describe('loadAuthSimulatorConfig', function describeLoadConfig () {
  it('reads every variable and decodes the key'
    , function readsVariables () {
      expect(loadAuthSimulatorConfig(validEnv())).toEqual({
        port: 3001
        , logLevel: 'info'
        , privateKeyPem: PEM
        , issuer: 'issuer'
        , audience: 'audience'
        , tokenTtlSeconds: 900
        , accountsFile: 'data/auth-accounts.json'
        , behavior: { mode: 'delay', delayMs: 5000 }
      })
    })

  it('fails without the private key', function failsWithoutKey () {
    const env = { ...validEnv(), AUTH_PRIVATE_KEY: '' }
    expect(function load () {
      loadAuthSimulatorConfig(env)
    }).toThrow('Missing environment variable AUTH_PRIVATE_KEY')
  })

  it.each([
    ['AUTH_SIMULATOR_PORT', '70000']
    , ['AUTH_SIMULATOR_MODE', 'broken']
    , ['AUTH_SIMULATOR_DELAY_MS', 'soon']
    , ['AUTH_TOKEN_TTL_SECONDS', '0']
  ])('fails with an invalid %s', function failsWithInvalid (name, value) {
    const env = { ...validEnv(), [name]: value }
    expect(function load () {
      loadAuthSimulatorConfig(env)
    }).toThrow(`Invalid ${name}: ${value}`)
  })
})
