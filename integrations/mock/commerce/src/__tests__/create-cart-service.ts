import { mock } from 'node:test'
import { CartService } from '../services'

/** A mock CartService in en-US for a guest, with a silent logger. */
export function createCartService() {
  return new CartService(
    { getCurrentLanguage: () => 'en-US' } as never,
    { setContext: mock.fn(), warn: mock.fn() } as never,
    { getOwner: async () => undefined } as never,
    {} as never
  )
}
