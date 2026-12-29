/**
 * Reading a server-rendered page for sign-in: the links it holds, and which
 * of them lead to a sign-in, sign-up, password or account page.
 */

/** Sign-in, sign-up, password and account pages of the default language. */
export const SIGN_IN_PAGES = [
  '/sign-in',
  '/sign-up',
  '/forgot-password',
  '/reset-password',
  '/account',
  '/account/orders',
]

/** The German sign-in page: opening it keeps German for the context's later unprefixed pages, so a test opens it alone. */
export const GERMAN_SIGN_IN_PAGE = '/de/sign-in'

/** The href of every link in server-rendered `html` (its markup, not the data its scripts carry). */
export function hrefsIn(html: string): string[] {
  return [...html.matchAll(/<a\b[^>]*\shref="([^"]*)"/g)].map(
    ([, href]) => href
  )
}

/** Whether `href` leads to a sign-in, sign-up, password or account page, in either language. */
export const isSignInPath = (href: string) =>
  /^(\/de)?\/(sign-in|sign-up|forgot-password|reset-password|account)([/?#]|$)/.test(
    href
  )
