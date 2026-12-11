// Waits until the scoring worker generates the Aura Event of a roll, asking
// as the given token (ADR-0013). Shared by the requests of bruno/scoring/,
// which Bruno loads with require.
async function waitForEvent (bru, rollId, token, attempts, intervalMs) {
  const base = bru.getEnvVar('baseUrl')
  const headers = { Authorization: `Bearer ${token}` }
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      await bru.sendRequest({ method: 'GET'
        , url: `${base}/rolls/${rollId}/event`, headers })
      return
    } catch (error) {
      // 404 until the worker generates it; anything else is a failure.
      const status = error.response?.status ?? error.status
      if (status !== 404 && !String(error.message).includes('404')) {
        throw error
      }
    }
    await bru.sleep(intervalMs)
  }
  const waitedMs = attempts * intervalMs
  throw new Error(`The roll had no Aura Event after ${waitedMs} ms: is the `
    + 'scoring worker up in PM2?')
}

module.exports = { waitForEvent }
