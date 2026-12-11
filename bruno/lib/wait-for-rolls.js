// Waits until every roll leaves PENDING, asking as the given token. The
// worker evaluates them in the background (ADR-0005). Shared by the requests
// that wait for the worker, which Bruno loads with require (in the desktop
// app, with the collection in developer mode).
async function waitForRolls (bru, rollIds, token, attempts, intervalMs) {
  const base = bru.getEnvVar('baseUrl')
  const headers = { Authorization: `Bearer ${token}` }
  async function isPending (rollId) {
    const response = await bru.sendRequest(
      { method: 'GET', url: `${base}/rolls/${rollId}`, headers })
    return response.data.status === 'PENDING'
  }
  for (let attempt = 0; attempt < attempts; attempt++) {
    const pending = await Promise.all(rollIds.map(isPending))
    if (!pending.includes(true)) {
      return
    }
    await bru.sleep(intervalMs)
  }
  const waitedMs = attempts * intervalMs
  throw new Error(`The rolls were not evaluated in ${waitedMs} ms: is the `
    + 'evaluation worker up in PM2?')
}

module.exports = { waitForRolls }
