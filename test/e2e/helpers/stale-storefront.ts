import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { parseEnv } from 'node:util'
import { STALE_APP_PORT } from '../config'
import { createHandler } from '../mock-bff/server'

const appDir = path.resolve(__dirname, '../../../apps/presentation')

// Loaded before Next: the cache reads its age from performance.now() and stores entries under Date.now()
const PRELOAD = `
  const now = performance.now.bind(performance)
  performance.now = () => now() + 86_400_000
  const timeout = AbortSignal.timeout.bind(AbortSignal)
  AbortSignal.timeout = (ms) => timeout(Math.min(ms, 3_000))
`

/**
 * A storefront of its own on the E2E build, in front of a BFF that can stop answering. Its clock runs a day ahead of
 * its Data Cache, so every cached read is stale at once, and none of its timeouts is longer than 3 s.
 */
export async function startStaleStorefront() {
  const answer = createHandler()
  let hanging = false
  const held = { opened: 0, open: 0 }
  const bff = http.createServer((req, res) => {
    if (!hanging) {
      return answer(req, res)
    }
    held.opened++
    held.open++
    res.on('close', () => held.open--)
  })
  bff.listen(0)
  await once(bff, 'listening')
  const app = spawn(
    process.execPath,
    [
      '--import',
      `data:text/javascript,${encodeURIComponent(PRELOAD)}`,
      '.next/standalone/apps/presentation/server.js',
    ],
    {
      cwd: appDir,
      // Every hung refresh logs an error, as it should
      stdio: 'ignore',
      env: {
        ...process.env,
        ...parseEnv(readFileSync(path.join(appDir, '.env.e2e'), 'utf8')),
        PORT: String(STALE_APP_PORT),
        NEXT_BFF_INTERNAL_URL: `http://localhost:${(bff.address() as AddressInfo).port}`,
      },
    }
  )
  // Listened for from the start: it may exit before stop(), e.g. when its port is taken
  const exited = once(app, 'exit')
  return {
    /** The cart page's status, 0 while the server starts. Dynamic: every request renders it from the cached reads. */
    cartStatus: () =>
      fetch(`http://localhost:${STALE_APP_PORT}/cart`).then(
        (res) => res.status,
        () => 0
      ),
    /** From now on the BFF takes every request and never answers. */
    hangBff: () => {
      hanging = true
    },
    /** The requests taken since: all of them, and those whose connection is still open. */
    held: () => ({ ...held }),
    stop: async () => {
      bff.closeAllConnections()
      bff.close()
      // Its port must be free for a retry
      app.kill('SIGKILL')
      await exited
    },
  }
}
