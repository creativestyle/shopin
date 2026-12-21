/**
 * Runs once before the server takes requests. Under `next start` Next only logs an error thrown here and keeps
 * serving, so an invalid SITE_URLS or a maintenance value the proxy cannot read exits the process itself, naming the
 * variable, instead of failing every page.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { getSiteUrls } = await import('@/lib/site-url')
    const { createMaintenance } = await import('@/lib/maintenance')
    const { isSiteHttps } = await import('@/lib/draft-mode')
    try {
      getSiteUrls()
      createMaintenance(process.env, isSiteHttps())
    } catch (error) {
      const { logger } = await import('@/lib/logger')
      logger.fatal(error instanceof Error ? error.message : String(error))
      process.exit(1)
    }
  }
}
