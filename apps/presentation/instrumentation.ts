import type { ServerResponse } from 'node:http'
import type { Socket } from 'node:net'

/**
 * How long requests may still run after SIGTERM. The last flush comes on top: the host must wait longer than both
 * together before it kills the process.
 */
const DRAIN_MS = 10_000
/** How long the exit waits for the last spans and metrics to be sent. */
const FLUSH_MS = 3_000

/**
 * Runs once before the server takes requests. Under `next start` Next only logs an error thrown here and keeps
 * serving, so an invalid SITE_URLS (or FRONTEND_URL without it) or a maintenance value the proxy cannot read exits
 * the process itself, naming the variable, instead of failing every page.
 *
 * Next.js emits its own spans once a tracer provider is registered; this registers one only when an OTLP endpoint
 * is configured (OTEL_EXPORTER_OTLP_ENDPOINT), so by default nothing leaves the process.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { BFF_WRITE_TIMEOUT_MS } = await import('@/lib/bff/core/bff-fetch')
    limitFetch(BFF_WRITE_TIMEOUT_MS + 5_000)
    const { getSiteUrls } = await import('@/lib/site-url')
    const { createMaintenance } = await import('@/lib/maintenance')
    const { isSiteHttps } = await import('@/lib/draft-mode')
    const { logger } = await import('@/lib/logger')
    try {
      getSiteUrls()
      createMaintenance(process.env, isSiteHttps())
    } catch (error) {
      logger.fatal(error instanceof Error ? error.message : String(error))
      process.exit(1)
    }
    const { startTracing } = await import('@core/logger-config/tracing')
    const shutdownTracing = startTracing('shopin-storefront')
    const { subscribe } = await import('node:diagnostics_channel')
    // Next's own SIGTERM handler closes the server, waits for open requests without a limit, then exits with 143
    // Known limit: that close comes first and cuts an answer that has ended but is still on its way to a slow client
    process.once('SIGTERM', () => {
      // With tracing on, that exit (or the drain timer's) first sends what is still queued; spans of requests still
      // running then are lost
      if (shutdownTracing) {
        const exit = process.exit.bind(process)
        let exiting = false
        process.exit = ((code) => {
          if (exiting) {
            return
          }
          exiting = true
          // Not unref'd: it alone may keep the process alive while the collector hangs
          setTimeout(() => exit(code), FLUSH_MS)
          // The last request is recorded in a `setImmediate` after its close
          setImmediate(() => void shutdownTracing().finally(() => exit(code)))
        }) as typeof process.exit
      }
      // Next gives no access to its server; Node's channels do. A connection left open would hold up the exit
      subscribe('http.server.request.start', (message) => {
        const { response } = message as { response: ServerResponse }
        response.setHeader('Connection', 'close')
      })
      subscribe('http.server.response.finish', (message) => {
        // This one only: `closeIdleConnections()` would also cut a response that is still being sent
        const { socket } = message as { socket: Socket }
        socket.destroySoon()
      })
      setTimeout(() => {
        logger.warn(
          `Drain time of ${DRAIN_MS} ms is over: exiting with connections still open`
        )
        process.exit(143)
      }, DRAIN_MS).unref()
    })
  }
}

/**
 * Ends every fetch of this server at `ms`. Next refreshes a stale cached read in the background without the caller's
 * signal, so no timeout of ours reaches that call. Works only because Next runs `register` before it patches `fetch`
 * and so sends through this one. Longer than the write timeout: bffFetch must give up first, since only its error is
 * read as an unreachable BFF.
 */
function limitFetch(ms: number) {
  const nativeFetch = globalThis.fetch
  globalThis.fetch = (input, init) => {
    const limit = AbortSignal.timeout(ms)
    const own =
      init?.signal ?? (input instanceof Request ? input.signal : undefined)
    // In the options: Node holds a signal that is only on a Request weakly
    const signal = own ? AbortSignal.any([own, limit]) : limit
    return nativeFetch(input, { ...init, signal })
  }
}
