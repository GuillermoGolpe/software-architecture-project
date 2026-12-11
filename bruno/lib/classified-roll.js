const { v4: uuidv4 } = require('uuid')
const { waitForEvent } = require('./wait-for-event')
const { waitForRolls } = require('./wait-for-rolls')

// Registers a roll in a battle and has a Moderator classify it, waiting for
// its Aura Event: the AI simulator in low-confidence mode sends every roll to
// review, so the classification is the one the demo needs (F7, F17). One
// roll at a time, so each one finds the table the one before left (F11).
async function classifiedRoll (bru, roll) {
  const base = bru.getEnvVar('baseUrl')
  const farmer = { Authorization: `Bearer ${roll.token}` }
  const registered = await bru.sendRequest({ method: 'POST'
    , url: `${base}/battles/${roll.battleId}/rolls`
    , headers: { ...farmer, 'Idempotency-Key': uuidv4() }
    , data: { description: roll.description } })
  // sendRequest throws on an error status; this catches an answer without
  // the roll, so the wait below does not blame the workers for it.
  const rollId = registered.data?.id
  if (rollId === undefined) {
    throw new Error(`The roll was not registered: ${registered.status}`)
  }
  await waitForRolls(bru, [rollId], roll.token, 30, 1000)
  await bru.sendRequest({ method: 'POST'
    , url: `${base}/moderation/rolls/${rollId}/classification`
    , headers: { Authorization: `Bearer ${roll.moderatorToken}` }
    , data: roll.classification })
  await waitForEvent(bru, rollId, roll.token, 30, 1000)
  return rollId
}

module.exports = { classifiedRoll }
