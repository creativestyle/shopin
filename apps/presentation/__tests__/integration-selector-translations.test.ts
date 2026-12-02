import enUS from '@core/i18n/en-US.json'
import deDE from '@core/i18n/de-DE.json'

const locales = { 'en-US': enUS, 'de-DE': deDE }
const CATEGORIES = ['commerce', 'search', 'cms', 'psp', 'auth']
const LABELS = [
  'title',
  'intro',
  'select',
  'selected',
  'currentSelection',
  'alsoSwitches',
  'notAvailable',
  'requires',
]

// Integration names and descriptions come from their descriptors; the switcher's own labels are translated
describe('integration switcher translations', () => {
  describe.each(Object.entries(locales))('%s', (_locale, messages) => {
    const labels = messages.integrationSelector as Record<string, unknown> & {
      categories: Record<string, string>
    }

    it.each(LABELS)('has %s', (label) => {
      expect(labels[label]).toEqual(expect.stringMatching(/\S/))
    })

    it.each(CATEGORIES)('names the %s category', (category) => {
      expect(labels.categories[category]).toEqual(expect.stringMatching(/\S/))
    })
  })
})
