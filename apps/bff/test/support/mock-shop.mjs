// Boot tests that build on the mock: the wiring setup wrote, patched before the built BFF loads so only the mock's
// packages serve (no vendor module starts, nothing reaches a network).
const CATEGORIES = ['commerce', 'search', 'cms', 'psp', 'auth']

const isMock =
  (category) =>
  ({ id, integration }) =>
    id === 'mock' && integration.descriptor.category === category

/**
 * Serves `categories` with the mock and leaves every other category out. Returns the node:test options for the
 * file's cases: a skip with the reason when setup did not install a mock package they need (e.g. commercetools
 * serves commerce), else none.
 */
export function onlyTheMock(wiring, categories) {
  const missing = categories.filter(
    (category) => !wiring.installed.some(isMock(category))
  )
  if (missing.length) {
    return {
      skip: `needs the mock's ${missing.join(', ')} (not installed: the config serves ${missing.join(', ')} with another integration)`,
    }
  }
  for (const category of CATEGORIES) {
    if (categories.includes(category)) {
      wiring.config[category] = 'mock'
    } else {
      delete wiring.config[category]
    }
  }
  const kept = wiring.installed.filter(({ id, integration }) =>
    categories.some((category) => isMock(category)({ id, integration }))
  )
  wiring.installed.splice(0, wiring.installed.length, ...kept)
  return {}
}
