import {
  createNotifier as createSharedNotifier
  , type DeliveryControl as SharedDeliveryControl
  , type Notifier as SharedNotifier
  , type NotifierOptions as SharedNotifierOptions
} from '../shared/notifier'
import type { RegistrationRequest } from './registry'

// The CNA delivers each notice once, twice or out of order (ADR-0007). It
// never loses one on purpose: farmers does not ask the CNA.
export const DELIVERIES = ['normal', 'duplicate', 'out-of-order'] as const

export type Delivery = typeof DELIVERIES[number]

export type DeliveryControl = SharedDeliveryControl<Delivery>

export type NotifierOptions = Omit<SharedNotifierOptions<RegistrationRequest>
  , 'name' | 'idField' | 'claimsOf' | 'logFieldsOf'>

export type Notifier = SharedNotifier<RegistrationRequest>

// The notice carries the full state of the request and its version.
export function createNotifier (options: NotifierOptions): Notifier {
  return createSharedNotifier({
    ...options
    , name: 'CNA notice'
    , idField: 'registrationRequestId'
    , claimsOf: (request) => ({
      status: request.status
      , nationalFarmerNumber: request.nationalFarmerNumber
      , version: request.version
    })
    , logFieldsOf: (request) => ({ registrationStatus: request.status })
  })
}
