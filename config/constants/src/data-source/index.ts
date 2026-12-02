/** Demo only: the visitor's choice of integrations (an encoded selection), set by the /setup page. */
export const INTEGRATIONS_COOKIE = 'integrations' as const

/** Demo only: the proxy sends the visitor's selection to the BFF in this header; the BFF reads it only with the demo on. */
export const INTEGRATIONS_HEADER = 'X-Integrations' as const
