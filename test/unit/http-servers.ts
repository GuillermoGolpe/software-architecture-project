import { createServer, type RequestListener, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

const servers: Server[] = []

// Serves a handler on a free port, so adapters talk to it over HTTP as they
// would to a real service (ADR-0003). Returns its base URL.
export async function listen (handler: RequestListener): Promise<string> {
  const server = createServer(handler)
  await new Promise<void>(function start (resolve) {
    server.listen(0, resolve)
  })
  servers.push(server)
  const { port } = server.address() as AddressInfo
  return `http://localhost:${port}`
}

export async function closeServers (): Promise<void> {
  for (const server of servers.splice(0)) {
    server.closeAllConnections()
    await new Promise(function close (resolve) {
      server.close(resolve)
    })
  }
}
