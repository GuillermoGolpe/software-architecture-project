import { loadAiSimulatorConfig } from '../../../../src/simulators/ai/config'

function validEnv (): NodeJS.ProcessEnv {
  return {
    AI_SIMULATOR_PORT: '3002'
    , LOG_LEVEL: 'info'
    , AI_SIMULATOR_MODE: 'low-confidence'
    , AI_SIMULATOR_DELAY_MS: '5000'
  }
}

describe('loadAiSimulatorConfig', function describeLoadConfig () {
  it('reads every variable', function readsVariables () {
    expect(loadAiSimulatorConfig(validEnv())).toEqual({
      port: 3002
      , logLevel: 'info'
      , behavior: { mode: 'low-confidence', delayMs: 5000 }
    })
  })

  it.each([
    ['AI_SIMULATOR_PORT', '70000']
    , ['AI_SIMULATOR_MODE', 'duplicate']
    , ['AI_SIMULATOR_DELAY_MS', 'soon']
  ])('fails with an invalid %s', function failsWithInvalid (name, value) {
    const env = { ...validEnv(), [name]: value }
    expect(function load () {
      loadAiSimulatorConfig(env)
    }).toThrow(`Invalid ${name}: ${value}`)
  })
})
