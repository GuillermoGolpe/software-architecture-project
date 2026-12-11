import {
  createInMemoryMetrics
} from '../../../../src/platform/metrics/in-memory'
import { registerQueueStates } from '../../../../src/platform/queue/metrics'
import type { QueueProducer } from '../../../../src/platform/queue/producer'

describe('registerQueueStates', function describeQueueStates () {
  it('reads each queue by state, with zero for a state BullMQ omits'
    , async function readsQueues () {
      const producer: QueueProducer = {
        add: () => Promise.resolve()
        , close: () => Promise.resolve()
        , counts: function counts (type) {
          const registered: Record<string, number> = {
            waiting: 3, active: 1, delayed: 2, failed: 0
          }
          const evaluated: Record<string, number> = { waiting: 5 }
          return Promise.resolve(type === 'roll-registered'
            ? registered
            : evaluated)
        }
      }
      const metrics = createInMemoryMetrics()
      registerQueueStates(metrics, producer
        , ['roll-registered', 'roll-evaluated'])

      const readings = await metrics.readState('queue_jobs')

      expect(readings).toContainEqual({
        labels: { queue: 'roll-registered', state: 'delayed' }, value: 2 })
      expect(readings).toContainEqual({
        labels: { queue: 'roll-evaluated', state: 'waiting' }, value: 5 })
      expect(readings).toContainEqual({
        labels: { queue: 'roll-evaluated', state: 'active' }, value: 0 })
      expect(readings).toHaveLength(8)
    })
})
