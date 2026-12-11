import { jest } from '@jest/globals'
import '@testing-library/jest-dom'
import type { ReactNode } from 'react'

// No image CDN from the shell: lib/image-loader reads it once, and a test that wants one sets it before loading it
delete process.env.NEXT_PUBLIC_IMAGE_CDN_URL
delete process.env.NEXT_PUBLIC_IMAGE_CDN_HOSTS

// The variant mechanism (proxy rewrites, variant keys, BFF headers) is tested with the real dimension and a few demo
// selections: a shop config has a single variant. The real registry has its own test
// (lib/variant/__tests__/registry.test.ts).
jest.mock('@/lib/variant/registry', () => ({
  VARIANT_DIMENSIONS: [
    {
      name: 'integrations',
      cookie: 'integrations',
      header: 'X-Integrations',
      allowed: [
        'acme_none_pages_none_acme',
        'mock_none_mock_mock_mock',
        'acme_finder_pages_none_acme',
      ],
      defaultValue: 'acme_none_pages_none_acme',
    },
  ],
}))

// Minimal next-intl mock for tests
jest.mock('next-intl', () => {
  const { createElement, Fragment } =
    jest.requireActual<typeof import('react')>('react')
  const useTranslations = (ns?: string) => {
    const t = (key: string) => (ns ? `${ns}.${key}` : key)
    // Renders each tag callback with the key as its chunks, so rich links are testable.
    t.rich = (key: string, values: Record<string, unknown> = {}) => {
      const tags = Object.values(values).filter(
        (value): value is (chunks: string) => ReactNode =>
          typeof value === 'function'
      )
      return tags.length === 0
        ? t(key)
        : createElement(Fragment, null, ...tags.map((tag) => tag(t(key))))
    }
    return t
  }
  const useLocale = () => 'en'
  return { useTranslations, useLocale }
})
