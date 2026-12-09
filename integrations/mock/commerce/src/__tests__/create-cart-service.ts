import { CartService } from '../services'

/** A mock CartService in en-US for a guest, with a silent logger. */
export function createCartService() {
  return new CartService(
    { getCurrentLanguage: () => 'en-US' } as never,
    { setContext: jest.fn(), warn: jest.fn() } as never,
    { getOwner: async () => undefined } as never,
    {} as never
  )
}
