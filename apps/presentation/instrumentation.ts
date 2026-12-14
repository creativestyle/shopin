/**
 * Runs once before the server takes requests: a throw here stops `next start` (exit 1), so an invalid SITE_URLS or
 * a maintenance value the proxy cannot read fails the start, naming the variable, instead of every page.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { getSiteUrls } = await import('@/lib/site-url')
    const { createMaintenance } = await import('@/lib/maintenance')
    const { isSiteHttps } = await import('@/lib/draft-mode')
    getSiteUrls()
    createMaintenance(process.env, isSiteHttps())
  }
}
