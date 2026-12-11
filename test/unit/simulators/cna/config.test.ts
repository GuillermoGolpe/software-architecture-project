import { loadCnaSimulatorConfig } from '../../../../src/simulators/cna/config'

const PEM = '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n'

function validEnv (): NodeJS.ProcessEnv {
  return {
    CNA_SIMULATOR_PORT: '3002'
    , LOG_LEVEL: 'info'
    , CNA_PRIVATE_KEY: Buffer.from(PEM).toString('base64')
    , CNA_ISSUER: 'issuer'
    , CNA_AUDIENCE: 'audience'
    , CNA_NOTICE_TTL_SECONDS: '300'
    , CNA_SIMULATOR_MODE: 'success'
    , CNA_SIMULATOR_DELAY_MS: '5000'
    , CNA_SIMULATOR_DELIVERY: 'duplicate'
    , CNA_SIMULATOR_NOTICE_RETRIES: '3'
    , CNA_SIMULATOR_NOTICE_RETRY_DELAY_MS: '1000'
  }
}

describe('loadCnaSimulatorConfig', function describeLoadConfig () {
  it('reads every variable and decodes the key'
    , function readsVariables () {
      expect(loadCnaSimulatorConfig(validEnv())).toEqual({
        port: 3002
        , logLevel: 'info'
        , privateKeyPem: PEM
        , issuer: 'issuer'
        , audience: 'audience'
        , noticeTtlSeconds: 300
        , noticeRetries: 3
        , noticeRetryDelayMs: 1000
        , behavior: { mode: 'success', delayMs: 5000 }
        , delivery: 'duplicate'
      })
    })

  it('fails without the private key', function failsWithoutKey () {
    const env = { ...validEnv(), CNA_PRIVATE_KEY: '' }
    expect(function load () {
      loadCnaSimulatorConfig(env)
    }).toThrow('Missing environment variable CNA_PRIVATE_KEY')
  })

  it.each([
    ['CNA_SIMULATOR_DELIVERY', 'never']
    , ['CNA_SIMULATOR_MODE', 'broken']
    , ['CNA_SIMULATOR_NOTICE_RETRIES', '-1']
    , ['CNA_NOTICE_TTL_SECONDS', '0']
  ])('fails with an invalid %s', function failsWithInvalid (name, value) {
    const env = { ...validEnv(), [name]: value }
    expect(function load () {
      loadCnaSimulatorConfig(env)
    }).toThrow(`Invalid ${name}: ${value}`)
  })
})
