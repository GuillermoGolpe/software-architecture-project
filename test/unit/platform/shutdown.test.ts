import { createLogger } from '../../../src/platform/logger'
import { createProcessExit } from '../../../src/platform/shutdown'

describe('createProcessExit', function describeProcessExit () {
  // fail sets the exit code of the test process: put it back.
  let exitCode: typeof process.exitCode

  beforeEach(function saveExitCode () {
    exitCode = process.exitCode
  })

  afterEach(function restoreExitCode () {
    process.exitCode = exitCode
  })

  // Records what closes, in order, with a parent channel like PM2's.
  function recordExit (connected: boolean, failToClose = false): {
    exit: ReturnType<typeof createProcessExit>
    steps: string[]
  } {
    const steps: string[] = []
    const exit = createProcessExit('Test worker', createLogger('silent')
      , async function closeParts () {
        await Promise.resolve()
        if (failToClose) {
          throw new Error('database close failed')
        }
        steps.push('parts')
      }
      , { connected
        , disconnect: function disconnect () {
          steps.push('disconnect')
        } })
    return { exit, steps }
  }

  it('closes the parts and marks the exit as failed on a fatal error'
    , async function fails () {
      const { exit, steps } = recordExit(true)

      exit.fail(new Error('boom'))
      await new Promise(setImmediate)

      expect(process.exitCode).toBe(1)
      expect(steps).toEqual(['parts', 'disconnect'])
    })

  it('leaves the channel of PM2 even when a part fails to close'
    , async function disconnectsOnFailure () {
      const { exit, steps } = recordExit(true, true)

      await expect(exit.close()).rejects.toThrow('database close failed')
      expect(steps).toEqual(['disconnect'])
    })

  it('does nothing with a channel outside PM2', async function noChannel () {
    const { exit, steps } = recordExit(false)

    await exit.close()

    expect(steps).toEqual(['parts'])
  })

  it('leaves the channel of PM2 after closing the parts, so the process ends'
    , async function disconnects () {
      const { exit, steps } = recordExit(true)

      await exit.close()

      expect(steps).toEqual(['parts', 'disconnect'])
    })
})
