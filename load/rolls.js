// What every scenario does: the demo Farmer of npm run db:seed registers
// rolls in the battle in progress of the seed (F6). Plain k6, as in its
// documentation: https://grafana.com/docs/k6/latest/
import { check, sleep } from 'k6'
import http from 'k6/http'
import { Counter } from 'k6/metrics'

export const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:3000'
const PROMETHEUS_URL = __ENV.PROMETHEUS_URL || 'http://127.0.0.1:9095'
export const BATTLE_ID = __ENV.BATTLE_ID
  || '6f1c2a40-0000-4000-8000-000000000001'
const EMAIL = __ENV.FARMER_EMAIL || 'farmer@auramax.demo'
const PASSWORD = __ENV.FARMER_PASSWORD || 'demo-farmer-password'
// With the AI simulator, the end of a run waits up to these minutes for
// every accepted roll to reach its event, and checks the whole flow. With
// Ollama, which evaluates a few rolls a minute, it stays in 0: the queue
// takes hours to empty, and Grafana shows how it grows.
const WAIT_FOR_EVENTS_MINUTES = Number(__ENV.WAIT_FOR_EVENTS_MINUTES || 0)
const CHECK_EVERY_S = 15

// The token of the auth service lasts 15 minutes: each virtual user logs in
// again before, so a long run keeps working.
const TOKEN_LIFE_MS = 10 * 60 * 1000

// The rolls the API accepted with a 201, to check that none is lost (R2).
const accepted = new Counter('rolls_accepted')

// The thresholds of the letter, the same in every scenario. This k6 has no
// object spread, so they are joined with Object.assign.
export const THRESHOLDS = Object.assign({
  // R1: the registration of a roll under 500 ms (p99, decided by Federico).
  'http_req_duration{name:register-roll}': ['p(99)<500']
  // R2: every roll is accepted, also during the peak.
  , 'checks{check:roll accepted}': ['rate==1']
  // R2: the backend has at least every roll that k6 saw accepted.
  , 'checks{check:no accepted roll lost}': ['rate==1']
}, WAIT_FOR_EVENTS_MINUTES > 0
  // R2, the whole flow: only when the end waits for the events.
  ? {
    'checks{check:every accepted roll resolved}': ['rate==1']
    , 'checks{check:every evaluated roll has its event}': ['rate==1']
  }
  : {})

// k6 cuts the end of a run at 60 s: it waits for the events, plus the time
// Prometheus takes to collect them.
export const TEARDOWN_TIMEOUT = `${WAIT_FOR_EVENTS_MINUTES * 60 + 120}s`

// The end summary shows the p99 and the maximum, the numbers of R1.
export const SUMMARY_TREND_STATS = ['avg', 'med', 'p(95)', 'p(99)', 'max']

let token = null
let loggedInAt = 0

// Logs in again before the token of the auth service expires.
export function authorization () {
  if (token === null || Date.now() - loggedInAt > TOKEN_LIFE_MS) {
    logIn()
  }
  return `Bearer ${token}`
}

function logIn () {
  const response = http.post(`${BASE_URL}/sessions`
    , JSON.stringify({ email: EMAIL, password: PASSWORD })
    , {
      headers: { 'Content-Type': 'application/json' }
      , tags: { name: 'log-in' }
    })
  check(response, { 'logged in': (r) => r.status === 201 })
  token = response.json('token')
  loggedInAt = Date.now()
}

// A random UUID v4 for the Idempotency-Key, so every request is a new roll.
// This k6 has no crypto.randomUUID, so it is built by hand.
function uuid () {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const random = Math.random() * 16 | 0
    return (c === 'x' ? random : (random & 0x3) | 0x8).toString(16)
  })
}

export function registerRoll (testId) {
  const response = http.post(`${BASE_URL}/battles/${BATTLE_ID}/rolls`
    , JSON.stringify({ description: 'Gané el torneo de ajedrez del barrio' })
    , {
      headers: {
        'Content-Type': 'application/json'
        , Authorization: authorization()
        , 'Idempotency-Key': uuid()
      }
      , tags: { name: 'register-roll' }
    })
  const ok = check(response, { 'roll accepted': (r) => r.status === 201 })
  if (ok) {
    accepted.add(1, { testid: testId })
  }
}

function queryPrometheus (query) {
  const response = http.get(`${PROMETHEUS_URL}/api/v1/query?query=`
    + encodeURIComponent(query), { tags: { name: 'prometheus' } })
  const result = response.json('data.result')
  return result.length === 0 ? 0 : Number(result[0].value[1])
}

const REGISTERED = 'sum(auramax_rolls_registered_total)'
// What the AI resolves: an evaluation, a review or a rejection.
const RESOLVED_BY_AI = 'sum(auramax_rolls_resolved_total'
  + '{type=~"evaluated|in_review|rejected_by_ai"})'
const EVALUATED = 'sum(auramax_rolls_resolved_total{type="evaluated"})'
const EVENTS = 'sum(auramax_aura_events_total{outcome="created"})'
// What still waits: rolls for the AI, and evaluated ones for their event.
const WAITING = 'max(auramax_rolls_pending{waiting="ai"})'
  + ' + max(auramax_outbox_open{type="roll-evaluated"})'

// Before the run: an id for this run, and what the processes counted.
export function startRun () {
  return {
    testId: `${Date.now()}`
    , registeredBefore: queryPrometheus(REGISTERED)
    , resolvedBefore: queryPrometheus(RESOLVED_BY_AI)
    , evaluatedBefore: queryPrometheus(EVALUATED)
    , eventsBefore: queryPrometheus(EVENTS)
  }
}

// After the run: wait for Prometheus to collect the last values (it asks
// every 15 s) and check that the API counted at least the rolls k6 saw
// accepted. It may count more: a request that timed out in k6 but reached
// the API, or other requests at the same time. Known limit: the count of
// the API lives in its memory, so if PM2 restarts the API during the run
// it starts again from 0 and this check fails without a roll lost.
export function checkNoneLost (run) {
  sleep(30)
  const registered = queryPrometheus(REGISTERED) - run.registeredBefore
  const seen = queryPrometheus(
    `sum(k6_rolls_accepted_total{testid="${run.testId}"})`)
  console.log(`k6 saw ${seen} rolls accepted; the API registered ${registered}`)
  check(registered, { 'no accepted roll lost': (count) => count >= seen })
  if (WAIT_FOR_EVENTS_MINUTES > 0) {
    checkEvents(run, seen)
  }
}

// Waits until nothing waits for the AI or for its event, then checks that
// the AI resolved every accepted roll and that every evaluated one has its
// event (R2, the whole flow). If the time runs out, it says how many wait.
function checkEvents (run, seen) {
  const deadline = Date.now() + WAIT_FOR_EVENTS_MINUTES * 60 * 1000
  let waiting = queryPrometheus(WAITING)
  while (waiting > 0 && Date.now() < deadline) {
    sleep(CHECK_EVERY_S)
    waiting = queryPrometheus(WAITING)
  }
  // The counters of the last rolls reach Prometheus in its next round.
  sleep(30)
  const resolved = queryPrometheus(RESOLVED_BY_AI) - run.resolvedBefore
  const evaluated = queryPrometheus(EVALUATED) - run.evaluatedBefore
  const events = queryPrometheus(EVENTS) - run.eventsBefore
  console.log(`still waiting ${waiting}; the AI resolved ${resolved}, `
    + `${evaluated} evaluated, ${events} events`)
  check(resolved, { 'every accepted roll resolved': (n) => n >= seen })
  check(events, { 'every evaluated roll has its event': (n) =>
    n >= evaluated })
}
