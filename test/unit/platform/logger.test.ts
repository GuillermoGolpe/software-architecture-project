import { createLogger } from '../../../src/platform/logger'
import { captureLogs } from './log-capture'

describe('createLogger', function describeCreateLogger () {
  it('writes the level as text and an ISO time', function writesFields () {
    const { destination, lines } = captureLogs()
    createLogger('info', destination).info({ battleId: 'b1' }, 'Started')
    expect(lines[0]).toMatchObject({
      level: 'info'
      , battleId: 'b1'
      , msg: 'Started'
    })
    expect(lines[0].time).toEqual(expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/))
  })

  it('writes errors under the error field', function writesError () {
    const { destination, lines } = captureLogs()
    createLogger('info', destination)
      .error({ error: new Error('boom') }, 'Failed')
    expect(lines[0].error).toMatchObject({ message: 'boom' })
  })

  it('hides secrets and tokens', function redactsSecrets () {
    const { destination, lines } = captureLogs()
    createLogger('info', destination).info({
      token: 'secret-token'
      , headers: { authorization: 'Bearer abc', cookie: 'session=abc' }
      , user: { password: 'hunter2' }
    }, 'Login')
    expect(JSON.stringify(lines[0])).not.toMatch(/secret-token|abc|hunter2/)
  })

  it('writes nothing below its level', function respectsLevel () {
    const { destination, lines } = captureLogs()
    createLogger('warn', destination).info('Ignored')
    expect(lines).toEqual([])
  })
})
