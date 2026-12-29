import type { SupportedLocale } from '@config/constants'

/**
 * The full-page error's copy of `common.errors.internalServerError`, `common.retry` and
 * `common.retrying`: importing the locale files there would add every translation to every page's JavaScript.
 */
export const SITE_ERROR_TEXT: Record<
  SupportedLocale,
  { title: string; retry: string; retrying: string }
> = {
  'en-US': {
    title: 'Something went wrong. Please try again.',
    retry: 'Try again',
    retrying: 'Trying again...',
  },
  'de-DE': {
    title: 'Etwas ist schiefgelaufen. Bitte versuchen Sie es erneut.',
    retry: 'Erneut versuchen',
    retrying: 'Wird erneut versucht...',
  },
}
