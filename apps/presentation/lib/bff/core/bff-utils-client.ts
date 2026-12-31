'use client'

/**
 * The BFF URL for client components: `/bff` on the page's own origin in the browser. While they render on the server,
 * where a relative URL has no origin, the internal one: Next never puts NEXT_BFF_INTERNAL_URL into the browser bundle.
 */
export function getBffClientUrl(): string {
  const internalUrl = process.env.NEXT_BFF_INTERNAL_URL
  return internalUrl || '/bff'
}
