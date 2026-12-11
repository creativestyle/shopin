import { defineRouting } from 'next-intl/routing'
import { I18N_CONFIG, getLocale, listLocales } from '@config/constants'

export const routing = defineRouting({
  locales: listLocales().map((l) => l.urlPrefix),
  defaultLocale: getLocale(I18N_CONFIG.defaultLocale).urlPrefix,
  localePrefix: 'as-needed',
  localeDetection: true,
  // No `Link` response header: next-intl builds it from the unchecked x-forwarded-host/-proto and with one slug for
  // every locale. Each page states its own hreflang alternates in its metadata.
  alternateLinks: false,
})
