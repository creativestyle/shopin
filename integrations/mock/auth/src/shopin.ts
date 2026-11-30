import { defineIntegration } from '@core/integration-kit'

/**
 * Mock identity provider (stand-in for Auth0). Its fixtures mark every e-mail as verified, so it may only
 * pair with mock commerce: never with a real customer base.
 */
export const mockIdentity = () =>
  defineIntegration({
    id: 'mock-identity',
    label: 'Sample sign-in',
    description: 'As a sample customer (alice@example.com)',
    requires: {
      auth: {
        needs: { commerce: 'mock' },
        reason: 'Sample sign-in signs in sample customers only',
      },
    },
    ports: {
      auth: () =>
        // lazy on purpose: reading the config must not load Nest (see Integration.ports in the kit)
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        (require('./identity') as typeof import('./identity')).default,
    },
  })
