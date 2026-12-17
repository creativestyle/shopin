import type { ReadonlyURLSearchParams } from 'next/navigation'
import { listLocales } from '@config/constants'
import { isSafeRelativePath } from './safe-relative-path'

type ClientSearchParams = ReadonlyURLSearchParams | URLSearchParams
type ServerSearchParams = Record<string, string | string[] | undefined>

const RETURN_TO_PARAM = 'returnTo'

// Locale-less like every caller builds it: redirects add the current locale
function stripLocale(path: string): string {
  const segment = /^\/([^/?#]+)/.exec(path)?.[1]
  if (!segment || !listLocales().some((l) => l.urlPrefix === segment)) {
    return path
  }
  const rest = path.slice(segment.length + 1)
  return rest.startsWith('/') ? rest : `/${rest}`
}

// Same-site paths only — anything else here is an open redirect.
export function sanitizeReturnTo(
  value: string | null | undefined
): string | null {
  if (!value) {
    return null
  }
  const path = stripLocale(value)
  return isSafeRelativePath(path) ? path : null
}

export function getReturnTo(
  searchParams?: ClientSearchParams | null
): string | null {
  return sanitizeReturnTo(searchParams?.get(RETURN_TO_PARAM))
}

export function getReturnToServer(
  searchParams?: ServerSearchParams | null
): string | null {
  const value = searchParams?.[RETURN_TO_PARAM]
  return sanitizeReturnTo(typeof value === 'string' ? value : null)
}

export function setReturnTo(
  params: URLSearchParams,
  returnTo: string | null
): void {
  const safe = sanitizeReturnTo(returnTo)
  if (safe) {
    params.set(RETURN_TO_PARAM, safe)
  }
}

export function setReturnToFromSearchParams(
  params: URLSearchParams,
  searchParams?: ClientSearchParams | ServerSearchParams | null
): void {
  if (!searchParams) {
    return
  }

  const returnTo =
    'get' in searchParams
      ? getReturnTo(searchParams as ClientSearchParams)
      : getReturnToServer(searchParams as ServerSearchParams)

  setReturnTo(params, returnTo)
}
