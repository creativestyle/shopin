import enUS from '@core/i18n/en-US.json'
import deDE from '@core/i18n/de-DE.json'

// No shop can configure a loyalty programme yet, so no text may promise a loyalty bonus or points
const LOYALTY_PROMISE = {
  'en-US':
    /loyalty|\b(?:collect|earn)\s+(?:[\w%-]+\s+){0,2}?(?<!pickup\s)(?:points?|rewards?)\b/i,
  'de-DE':
    /treue|(?<!abhol)punkte\s+sammeln|samm(?:le|eln)\s+(?:\S+\s+){0,3}?\S*(?<!abhol)(?:punkte?|prämien?)\b/i,
}
const locales = { 'en-US': enUS, 'de-DE': deDE }

const texts = (messages: unknown): string[] =>
  typeof messages === 'string'
    ? [messages]
    : Object.values(messages as object).flatMap(texts)

describe('no loyalty promise', () => {
  it.each([
    ['en-US', 'Use your account and collect points for this purchase', true],
    ['en-US', 'Collect 3% loyalty bonus', true],
    ['en-US', 'Earn rewards with this purchase', true],
    ['en-US', 'Agree to the terms of SHOPINCLUB via the API endpoints', false],
    ['en-US', 'Choose a pickup point', false],
    ['en-US', 'Collect your order at a pickup point near you', false],
    ['en-US', 'Click & collect: choose one of 3 pickup points', false],
    ['en-US', 'Collect from pickup points', false],
    ['en-US', 'Free bonus gift with orders over €50', false],
    ['de-DE', 'Konto erstellen und SHOPINCLUB-Punkte sammeln', true],
    ['de-DE', '3% Treuebonus sammeln', true],
    ['de-DE', 'Sammeln Sie 1 Bonuspunkt oder eine Prämie', true],
    ['de-DE', 'Sammle Punkte bei jedem Einkauf', true],
    ['de-DE', 'Ich habe die AGB des SHOPINCLUBs gelesen', false],
    ['de-DE', 'Abholpunkte in Ihrer Nähe', false],
    ['de-DE', 'Abholpunkte sammeln Ihre Pakete', false],
    ['de-DE', 'Sammle dein Paket am Abholpunkt', false],
    ['de-DE', 'Bonusartikel gratis ab 50 €', false],
  ] as const)('%s pattern on "%s" matches: %s', (locale, text, matches) => {
    expect(LOYALTY_PROMISE[locale].test(text)).toBe(matches)
  })

  it.each(Object.entries(locales))(
    'no %s message promises one',
    (locale, messages) => {
      const pattern = LOYALTY_PROMISE[locale as keyof typeof LOYALTY_PROMISE]
      expect(texts(messages).filter((text) => pattern.test(text))).toEqual([])
    }
  )
})
