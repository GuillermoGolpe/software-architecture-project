import { withTimeout } from '../../../src/platform/timeout'

describe('withTimeout', function describeWithTimeout () {
  it('returns what the work gives when it ends in time'
    , async function returnsResult () {
      expect(await withTimeout(Promise.resolve('done'), 50, 'The work'))
        .toBe('done')
    })

  it('gives up on work that never ends, naming what did not answer'
    , async function givesUp () {
      const never = new Promise<never>(function neverEnds () {})
      await expect(withTimeout(never, 10, 'The check')).rejects
        .toThrow('The check did not answer within 10 ms')
    })
})
