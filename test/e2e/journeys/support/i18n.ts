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

const isIcu = (value: string) => /\{\s*\w+\s*,/.test(value)

/** A message that is one plural and nothing else, `{count, plural, =0 {…} one {# …} other {# …}}`, formatted for `values`. */
function plural(text: string, values: Values, locale: Locale): string {
  const [, name = '', body = ''] =
    /^\{\s*(\w+)\s*,\s*plural\s*,(.*)\}$/s.exec(text) ?? []
  const branches = new Map(
    [...body.matchAll(/(=\d+|\w+)\s*\{([^{}]*)\}/g)].map(
      ([, selector = '', branch = '']) => [selector, branch] as const
    )
  )
  const count = Number(values[name])
  const branch =
    branches.get(`=${count}`) ??
    branches.get(new Intl.PluralRules(locale).select(count)) ??
    branches.get('other')
  if (!name || branch === undefined || Number.isNaN(count)) {
    throw new Error(`t() formats only a plain plural message, not "${text}"`)
  }
  return branch.replace(/#/g, new Intl.NumberFormat(locale).format(count))
}

function message(key: string, locale: Locale, icu = false): string {
  const value = key
    .split('.')
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      LOCALES[locale].messages
    )
  if (typeof value !== 'string') {
    throw new Error(`Missing translation "${key}" in ${locale}`)
  }
  if (!icu && isIcu(value)) {
    throw new Error(`ICU message "${key}" is supported by t() only`)
  }
  return value
}

/** Text for a core/i18n key, as the storefront renders it; in `locale` once a test switched the language. A plural message is formatted as next-intl does. */
export function t(
  key: string,
  values: Values = {},
  locale: Locale = LOCALE
): string {
  const text = message(key, locale, true)
  if (isIcu(text)) {
    return plural(text, values, locale)
  }
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in values ? String(values[name]) : match
  )
}

/** Pattern for any count a plural message (`{count, plural, …}`) says; the digits of one it says in digits are the first group. */
export function tCountPattern(key: string, locale: Locale = LOCALE): RegExp {
  const sample = 987654
  const [before = '', after = ''] = t(key, { count: sample }, locale).split(
    new Intl.NumberFormat(locale).format(sample)
  )
  const worded = [0, 1].map((count) => escapeRegExp(t(key, { count }, locale)))
  return new RegExp(
    `^(?:${worded.join('|')}|${escapeRegExp(before)}(\\d[\\d.,\\s]*)${escapeRegExp(after)})$`
  )
}

/** Reads the count a plural message says in `text`; undefined when `text` is none of its wordings. */
export function readCount(
  key: string,
  text: string,
  locale: Locale = LOCALE
): number | undefined {
  const worded = [0, 1].find((count) => text === t(key, { count }, locale))
  if (worded !== undefined) {
    return worded
  }
  const digits = tCountPattern(key, locale).exec(text)?.[1]
  return digits === undefined ? undefined : Number(digits.replace(/\D/g, ''))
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
