import {
  createInMemoryMetrics
} from '../../../../src/platform/metrics/in-memory'

const ROLLS = { name: 'rolls_total', help: 'Rolls', labelNames: ['type'] }

describe('in-memory metrics', function describeInMemory () {
  it('counts each set of labels apart', function countsByLabels () {
    const metrics = createInMemoryMetrics()
    const rolls = metrics.counter(ROLLS)
    rolls.inc({ type: 'registered' })
    rolls.inc({ type: 'registered' })
    rolls.inc({ type: 'evaluated' })

    expect(metrics.count('rolls_total', { type: 'registered' })).toBe(2)
    expect(metrics.count('rolls_total', { type: 'evaluated' })).toBe(1)
    expect(metrics.count('rolls_total', { type: 'in-review' })).toBe(0)
  })

  it('keeps the observations of a histogram', function keepsObservations () {
    const metrics = createInMemoryMetrics()
    const duration = metrics.histogram({
      name: 'evaluation_seconds', help: 'Evaluation', labelNames: ['type']
      , buckets: [1, 5]
    })
    duration.observe({ type: 'ai-call' }, 0.4)
    duration.observe({ type: 'ai-call' }, 2)

    expect(metrics.observations('evaluation_seconds', { type: 'ai-call' }))
      .toEqual([0.4, 2])
  })

  it('reads a state when asked', async function readsState () {
    const metrics = createInMemoryMetrics()
    let pending = 3
    metrics.state({
      name: 'rolls_pending', help: 'Pending', labelNames: ['waiting']
      , read: function read () {
        return Promise.resolve([{ labels: { waiting: 'ai' }, value: pending }])
      }
    })
    pending = 5

    expect(await metrics.readState('rolls_pending'))
      .toEqual([{ labels: { waiting: 'ai' }, value: 5 }])
  })

  it('rejects labels the metric does not declare', function rejectsLabels () {
    const rolls = createInMemoryMetrics().counter(ROLLS)

    expect(function incWithOtherLabel () {
      rolls.inc({ kind: 'registered' })
    }).toThrow('rolls_total takes the labels type, not kind')
  })

  it('rejects a metric defined twice', function rejectsTwice () {
    const metrics = createInMemoryMetrics()
    metrics.counter(ROLLS)

    expect(function defineAgain () {
      metrics.counter(ROLLS)
    }).toThrow('The metric rolls_total is defined twice')
  })

  it('checks the labels of a histogram too', function checksHistogram () {
    const duration = createInMemoryMetrics().histogram({
      name: 'evaluation_seconds', help: 'Evaluation', labelNames: ['type']
      , buckets: [1]
    })

    expect(function observeWithoutLabels () {
      duration.observe({}, 1)
    }).toThrow('evaluation_seconds takes the labels type, not ')
  })

  it('fails to read a state that is not defined', async function noState () {
    await expect(createInMemoryMetrics().readState('rolls_pending'))
      .rejects.toThrow('The state rolls_pending is not defined')
  })
})
