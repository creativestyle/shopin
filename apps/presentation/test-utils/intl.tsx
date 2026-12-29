import type { ReactElement } from 'react'
import { render } from '@testing-library/react'
import enUS from '@core/i18n/en-US.json'
import deDE from '@core/i18n/de-DE.json'

// The real provider: jest.setup mocks next-intl, so a test file using this calls jest.unmock('next-intl')
const { NextIntlClientProvider } =
  jest.requireActual<typeof import('next-intl')>('next-intl')

const MESSAGES = { en: enUS, de: deDE }

export type TestLocale = keyof typeof MESSAGES

/** Renders `ui` with the storefront's real messages for `locale`. */
export function renderInLocale(ui: ReactElement, locale: TestLocale) {
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={MESSAGES[locale]}
      onError={(error) => {
        throw error
      }}
    >
      {ui}
    </NextIntlClientProvider>
  )
}
