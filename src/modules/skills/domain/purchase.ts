import { z } from 'zod'
import { ID, INTEGER } from '../../../platform/schemas'

// Approved and rejected are final (ADR-0012).
export const PURCHASE_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const

export type PurchaseStatus = typeof PURCHASE_STATUSES[number]

export interface Purchase {
  id: string
  farmerId: string
  skillId: string
  units: number
  // The price paid for each unit, kept if the Skill changes (ADR-0011).
  unitPrice: number
  consumable: boolean
  status: PurchaseStatus
  // Of the last answer of the gateway applied; 0 before the first one.
  version: number
  createdAt: Date
}

// What the gateway says of a payment: its full state and version.
export const PAYMENT_STATE = z.object({
  status: z.enum(PURCHASE_STATUSES)
  , version: INTEGER.min(1)
})

export type PaymentState = z.infer<typeof PAYMENT_STATE>

export interface InventoryItem {
  skillId: string
  name: string
  available: number
  reserved: number
}

export const MAX_UNITS = 100

const PURCHASE_ORDER = z.object({
  skillId: ID
  , units: z.int().min(1).max(MAX_UNITS).default(1)
})

export type PurchaseOrder = z.infer<typeof PURCHASE_ORDER>

export function parsePurchaseOrder (body: unknown): PurchaseOrder | null {
  return PURCHASE_ORDER.safeParse(body).data ?? null
}

export function parsePaymentState (value: unknown): PaymentState | null {
  return PAYMENT_STATE.safeParse(value).data ?? null
}

// The same order again, so a repeated request gets the purchase it made.
export function isSameOrder (
  purchase: Purchase
  , order: PurchaseOrder
): boolean {
  return purchase.skillId === order.skillId && purchase.units === order.units
}
