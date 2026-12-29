import type { Config } from 'jest'
import nextJest from 'next/jest.js'

// West of UTC, so a date shown without its time zone is off by a day here, as for shoppers there
process.env.TZ = 'America/New_York'

const createJestConfig = nextJest({
  dir: './',
})

const config: Config = {
  coverageProvider: 'v8',
  testEnvironment: 'jsdom',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  moduleNameMapper: {
    // next-intl subpath exports are ESM-only; swap with CJS shims for Jest.
    // Note: '^@/lib/navigation$' can't be used here — nextJest inserts '^@/(.*)$'
    // from tsconfig paths before user entries, so the specific mock is always shadowed.
    // Mocking next-intl/* directly is the reliable fix.
    '^next-intl/routing$': '<rootDir>/__mocks__/next-intl-routing.js',
    '^next-intl/navigation$': '<rootDir>/__mocks__/next-intl-navigation.js',
    '^@/(.*)$': '<rootDir>/$1',
    '^.+\\.(svg)$': '<rootDir>/__mocks__/svg.tsx',
  },
}

// next-intl's middleware (and the @formatjs code it imports) ships ESM only: let next/jest compile it too,
// so i18n/__tests__/routing.test.ts runs the real middleware. A next/jest pattern change shows as an ESM error there.
// use-intl and intl-messageformat: for the real provider in test-utils/intl.
const jestConfig = async (): Promise<Config> => {
  const resolved = await createJestConfig(config)()
  return {
    ...resolved,
    transformIgnorePatterns: resolved.transformIgnorePatterns?.map((p) =>
      p.replace(
        '(?!(geist',
        '(?!(next-intl|use-intl|intl-messageformat|@formatjs|geist'
      )
    ),
  }
}

export default jestConfig
