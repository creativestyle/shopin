// The E2E stack's stand-ins (test/e2e/stack/start-stack.ts, bffFallbackEnv): a vendor boots, a request fails fast
const DEAD_URL = 'http://127.0.0.1:9'
const STAND_INS = {
  COMMERCETOOLS_CLIENT_ID: 'e2e',
  COMMERCETOOLS_CLIENT_SECRET: 'e2e',
  COMMERCETOOLS_PROJECT_KEY: 'e2e',
  COMMERCETOOLS_API_URL: DEAD_URL,
  COMMERCETOOLS_AUTH_URL: DEAD_URL,
  CONTENTFUL_SPACE: 'e2e',
  CONTENTFUL_ENVIRONMENT: 'e2e',
  CONTENTFUL_ACCESS_TOKEN: 'e2e',
  ALGOLIA_APP_ID: 'e2e',
  ALGOLIA_SEARCH_API_KEY: 'e2e',
  ALGOLIA_INDEX_NAME: 'e2e',
}

/**
 * Before the built BFF loads: the variables the config's vendors need get the stand-ins (the mock needs none), so
 * it starts on any config, and no vendor variable of the root .env or the shell reaches a real project.
 */
function useStandIns(installed) {
  for (const name of Object.keys(process.env)) {
    if (/^(COMMERCETOOLS|CONTENTFUL|ALGOLIA)_/.test(name)) {
      delete process.env[name]
    }
  }
  for (const { integration } of installed) {
    for (const name of integration.descriptor.env) {
      if (!(name in STAND_INS)) {
        throw new Error(`No stand-in for ${name}: add one to STAND_INS`)
      }
      process.env[name] = STAND_INS[name]
    }
    // set, so the root .env cannot fill them in
    for (const name of integration.descriptor.optionalEnv ?? []) {
      process.env[name] ??= ''
    }
  }
}

module.exports = { STAND_INS, useStandIns }
