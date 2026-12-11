export const STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const

export type Status = typeof STATUSES[number]

// What the gateway does with a new payment, changed at runtime so the demo
// shows each answer of the letter: approved, pending or rejected.
export const OUTCOMES = ['approve', 'pending', 'reject'] as const

export type Outcome = typeof OUTCOMES[number]

export interface OutcomeControl {
  outcome: Outcome
}

export interface Submission {
  // The backend's purchase id, which the gateway takes as its key, so a
  // retried start never charges twice (ADR-0012).
  id: string
  amount: number
  callbackUrl: string
}

// The full state the gateway notifies, never a change (ADR-0012).
export interface Payment extends Submission {
  status: Status
  version: number
}

export type Decision =
  | { status: 'changed', payment: Payment }
  | { status: 'not-found' }
  | { status: 'not-pending' }

export interface Ledger {
  // notices: what a new payment notifies, pending first and, when the
  // outcome decides it at once, its decision, so they can arrive out of
  // order or twice.
  start: (submission: Submission) => {
    payment: Payment
    created: boolean
    notices: Payment[]
  }
  find: (id: string) => Payment | null
  // The demo decides a pending payment by hand.
  decide: (id: string, status: Status) => Decision
}

const DECISIONS: Record<Outcome, Status | null> = {
  approve: 'APPROVED'
  , reject: 'REJECTED'
  , pending: null
}

// Kept in memory: restarting the simulator forgets its payments.
export function createLedger (control: OutcomeControl): Ledger {
  const payments = new Map<string, Payment>()

  // Approved and rejected are final (ADR-0012).
  function change (payment: Payment, status: Status): Payment {
    payment.status = status
    payment.version++
    return { ...payment }
  }

  return {
    start: function start (submission) {
      const existing = payments.get(submission.id)
      if (existing !== undefined) {
        return { payment: { ...existing }, created: false, notices: [] }
      }
      const payment: Payment = { ...submission, status: 'PENDING'
        , version: 1 }
      payments.set(payment.id, payment)
      const pending = { ...payment }
      const decision = DECISIONS[control.outcome]
      if (decision === null) {
        return { payment: pending, created: true, notices: [pending] }
      }
      const decided = change(payment, decision)
      return { payment: decided, created: true, notices: [pending, decided] }
    }
    , find: function find (id) {
      const payment = payments.get(id)
      return payment === undefined ? null : { ...payment }
    }
    , decide: function decide (id, status) {
      const payment = payments.get(id)
      if (payment === undefined) {
        return { status: 'not-found' }
      }
      if (payment.status !== 'PENDING' || status === 'PENDING') {
        return { status: 'not-pending' }
      }
      return { status: 'changed', payment: change(payment, status) }
    }
  }
}
