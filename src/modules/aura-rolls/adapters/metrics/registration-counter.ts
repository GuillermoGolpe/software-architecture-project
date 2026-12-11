import type { Metrics } from '../../../../platform/metrics/metrics'
import type { RegistrationCounter } from '../../application/register-roll'

// The rolls the API accepts (R7, ADR-0009). The dashboard compares them with
// rolls_resolved_total, which evaluation counts.
export function createRegistrationCounter (
  metrics: Metrics
): RegistrationCounter {
  const registered = metrics.counter({
    name: 'rolls_registered_total'
    , help: 'Rolls accepted by the API, without the repeated requests'
    , labelNames: []
  })
  return {
    registered: function count () {
      registered.inc({})
    }
  }
}
