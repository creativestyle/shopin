/**
 * Runs once at server start. Next only logs an error thrown here and keeps serving,
 * so an invalid SITE_URLS exits the process itself instead of failing every request.
 * Node-only modules are imported inside the runtime check (Next calls this in every runtime).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { getSiteUrls } = await import('@/lib/site-url')
    try {
      getSiteUrls()
    } catch (error) {
      const { logger } = await import('@/lib/logger')
      logger.fatal(error instanceof Error ? error.message : String(error))
      process.exit(1)
    }
  }
}
