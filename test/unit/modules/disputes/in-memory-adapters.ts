import { randomUUID } from 'node:crypto'
import type {
  DisputedEvent
  , DisputeStore
} from '../../../../src/modules/disputes/application/ports'
import type {
  Dispute
  , Resolution
} from '../../../../src/modules/disputes/domain/dispute'

export interface InMemoryDisputeStore extends DisputeStore {
  disputes: Dispute[]
  resolutions: Resolution[]
  // The disputes a Second Chance voided, which have no moderator.
  voided: string[]
}

// The guarantees of the tables, kept in memory: one dispute per Farmer and
// event, and one resolution per dispute.
export function createInMemoryDisputeStore (): InMemoryDisputeStore {
  const disputes: Dispute[] = []
  const resolutions: Resolution[] = []
  const voided: string[] = []

  function isPending (dispute: Dispute): boolean {
    return !resolutions.some(({ disputeId }) => disputeId === dispute.id)
      && !voided.includes(dispute.id)
  }

  function resolve (
    disputeId: string
    , moderatorId: string
    , decision: Resolution['decision']
  ): Resolution {
    const resolution = { id: randomUUID(), disputeId, moderatorId, decision
      , resolvedAt: new Date() }
    resolutions.push(resolution)
    return resolution
  }

  return {
    disputes
    , resolutions
    , voided
    , runInTransaction: async function runInTransaction (work) {
      return await work({})
    }
    , insertDispute: async function insertDispute (dispute) {
      if (disputes.some(({ eventId, farmerId }) => eventId === dispute.eventId
        && farmerId === dispute.farmerId)) {
        return await Promise.resolve(null)
      }
      const created = { id: randomUUID(), eventId: dispute.eventId
        , battleId: dispute.battleId, farmerId: dispute.farmerId
        , reason: dispute.reason, createdAt: new Date() }
      disputes.push(created)
      return created
    }
    , findDispute: async function findDispute (disputeId) {
      return await Promise.resolve(
        disputes.find(({ id }) => id === disputeId) ?? null)
    }
    , listPending: async function listPending (excludedBattleIds, limit) {
      return await Promise.resolve(disputes.filter((dispute) =>
        isPending(dispute) && !excludedBattleIds.includes(dispute.battleId))
        .slice(0, limit))
    }
    , lockEventDisputes: async function lockEventDisputes (eventId) {
      return await Promise.resolve({ annulled: resolutions.some((resolution) =>
        resolution.decision === 'ANNULLED' && disputes.some(({ id
          , eventId: disputed }) => id === resolution.disputeId
          && disputed === eventId)) })
    }
    , insertResolution: async function insertResolution (resolution) {
      const dispute = disputes.find(({ id }) => id === resolution.disputeId)
      if (dispute === undefined || !isPending(dispute)) {
        return await Promise.resolve(null)
      }
      return resolve(dispute.id, resolution.moderatorId, resolution.decision)
    }
    , annulPending: async function annulPending (eventId, { moderatorId }) {
      for (const dispute of disputes) {
        if (dispute.eventId === eventId && isPending(dispute)) {
          resolve(dispute.id, moderatorId, 'ANNULLED')
        }
      }
      await Promise.resolve()
    }
    , voidPending: async function voidPending (eventId) {
      for (const dispute of disputes) {
        if (dispute.eventId === eventId && isPending(dispute)) {
          voided.push(dispute.id)
        }
      }
      await Promise.resolve()
    }
  }
}

export type EventFixture = DisputedEvent & { id: string }

export function createEvent (
  fields: Partial<EventFixture> = {}
): EventFixture {
  return { id: randomUUID(), battleId: randomUUID(), invalidatedAt: null
    , ...fields }
}
