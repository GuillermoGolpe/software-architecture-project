import {
  loadBehavior
  , parseBehavior
} from '../../../../src/simulators/shared/control'

const MODES = ['success', 'down'] as const

describe('parseBehavior', function describeParseBehavior () {
  it('accepts every mode with a delay', function acceptsModes () {
    for (const mode of MODES) {
      expect(parseBehavior(MODES, { mode, delayMs: 0 }))
        .toEqual({ mode, delayMs: 0 })
    }
  })

  it.each([
    ['an unknown mode', { mode: 'broken', delayMs: 0 }]
    , ['a negative delay', { mode: 'success', delayMs: -1 }]
    , ['a fractional delay', { mode: 'success', delayMs: 1.5 }]
    , ['a missing delay', { mode: 'success' }]
    , ['no body', null]
  ])('rejects %s', function rejects (name, body) {
    expect(parseBehavior(MODES, body)).toBeNull()
  })
})

describe('loadBehavior', function describeLoadBehavior () {
  const env = { TEST_MODE: 'down', TEST_DELAY_MS: '250' }

  it('reads the mode and the delay of the prefix', function readsBehavior () {
    expect(loadBehavior(MODES, env, 'TEST'))
      .toEqual({ mode: 'down', delayMs: 250 })
  })

  it.each([
    ['TEST_MODE', 'broken']
    , ['TEST_DELAY_MS', '-1']
  ])('fails with an invalid %s', function failsWithInvalid (name, value) {
    expect(function load () {
      loadBehavior(MODES, { ...env, [name]: value }, 'TEST')
    }).toThrow(`Invalid ${name}: ${value}`)
  })

  it('fails without the mode', function failsWithoutMode () {
    expect(function load () {
      loadBehavior(MODES, { TEST_DELAY_MS: '0' }, 'TEST')
    }).toThrow('Missing environment variable TEST_MODE')
  })
})
