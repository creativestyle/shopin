import enUS from '../../../../core/i18n/en-US.json'
import deDE from '../../../../core/i18n/de-DE.json'

const LOCALES = {
  'en-US': { messages: enUS, pathPrefix: '', linkPrefix: '/en' },
  'de-DE': { messages: deDE, pathPrefix: '/de', linkPrefix: '/de' },
}

export type Locale = keyof typeof LOCALES

function resolveLocale(value = 'en-US'): Locale {
  if (!(value in LOCALES)) {
    throw new Error(
      `E2E_LOCALE must be one of ${Object.keys(LOCALES).join(', ')}`
    )
  }
  return value as Locale
}

/** Storefront language of the run; `E2E_LOCALE=de-DE` runs the same specs in German. */
export const LOCALE = resolveLocale(process.env.E2E_LOCALE)

/** The storefront's other language: where a language switch from `LOCALE` goes. */
export const OTHER_LOCALE = (Object.keys(LOCALES) as Locale[]).find(
  (locale) => locale !== LOCALE
)!

type Values = Record<string, string | number>

function message(key: string, locale: Locale): string {
  const value = key
    .split('.')
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      LOCALES[locale].messages
    )
  if (typeof value !== 'string') {
    throw new Error(`Missing translation "${key}" in ${locale}`)
  }
  if (/\{\s*\w+\s*,/.test(value)) {
    throw new Error(`ICU message "${key}" is not supported by t()`)
  }
  return value
}

/** Text for a core/i18n key, as the storefront renders it; in `locale` once a test switched the language. */
export function t(
  key: string,
  values: Values = {},
  locale: Locale = LOCALE
): string {
  return message(key, locale).replace(/\{(\w+)\}/g, (match, name: string) =>
    name in values ? String(values[name]) : match
  )
}

export const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function pattern(
  key: string,
  values: Values,
  capture?: string,
  locale: Locale = LOCALE
): RegExp {
  const source = message(key, locale)
    .split(/(\{\w+\})/)
    .map((part) => {
      const name = /^\{(\w+)\}$/.exec(part)?.[1]
      if (!name) {
        return escapeRegExp(part)
      }
      if (name === capture) {
        return '(.+)'
      }
      return name in values ? escapeRegExp(String(values[name])) : '.+'
    })
    .join('')
  return new RegExp(`^${source}$`)
}

/** Pattern for a translated text; placeholders without a value match any text. */
export function tPattern(
  key: string,
  values: Values = {},
  locale: Locale = LOCALE
): RegExp {
  return pattern(key, values, undefined, locale)
}

/** Like tPattern(), with the placeholder `capture` as its first group. */
export function tCapture(
  key: string,
  capture: string,
  values: Values = {}
): RegExp {
  return pattern(key, values, capture)
}

/** Locale-prefixed path, e.g. /cart → /de/cart. */
export function localePath(path: string, locale: Locale = LOCALE): string {
  const prefix = LOCALES[locale].pathPrefix
  return path === '/' ? prefix || '/' : `${prefix}${path}`
}

/** Path with the locale's prefix, the default language's too (/en/cart): a link that names its language. */
export function linkPath(path: string, locale: Locale = LOCALE): string {
  return `${LOCALES[locale].linkPrefix}${path}`
}
