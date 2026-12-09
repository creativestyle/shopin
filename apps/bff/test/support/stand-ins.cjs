// Stand-ins like the E2E stack's (test/e2e/stack/start-stack.ts, bffFallbackEnv): a vendor boots, a request fails fast
const DEAD_URL = 'http://127.0.0.1:9'

/**
 * Before the built BFF loads: every variable the config's vendors declare gets a stand-in (the mock's are its own),
 * required ones a value, optional ones empty, so it starts on any config, and set here they win over the root .env:
 * no vendor variable of the root .env or the shell reaches a real project. Returns what it set.
 * An option's variable (COMMERCETOOLS_STORE_KEYS) gets none: it is shop config the shop config could give, not a
 * credential, so the root .env or the shell gives it.
 */
function useStandIns(installed) {
  const standIns = Object.fromEntries(
    installed
      .filter(({ id }) => id !== 'mock')
      .flatMap(({ integration: { descriptor } }) => {
        const options = new Set(
          Object.values(descriptor.options ?? {}).map((option) => option.env)
        )
        return [
          ...descriptor.env.map((name) => [
            name,
            name.endsWith('_URL') ? DEAD_URL : 'e2e',
          ]),
          ...(descriptor.optionalEnv ?? [])
            .filter((name) => !options.has(name))
            .map((name) => [name, '']),
        ]
      })
  )
  Object.assign(process.env, standIns)
  return standIns
}

module.exports = { useStandIns }
