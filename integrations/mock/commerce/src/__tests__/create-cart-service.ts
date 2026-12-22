import { before, mock } from 'node:test'
import type { Faker } from '@faker-js/faker' with {
  'resolution-mode': 'import',
}
import { CartService } from '../services'

let faker: Faker
before(async () => {
  ;({ faker } = await import('@faker-js/faker'))
})

/** The en-US MockApi, its faker loaded before the tests run. */
export const enUsMockApi = { getFaker: () => faker } as never

/** A mock CartService in en-US, with a silent logger; `owner` owns the carts it creates. */
export function createCartService(owner?: string) {
  return new CartService(
    { getCurrentLanguage: () => 'en-US' } as never,
    { setContext: mock.fn(), warn: mock.fn() } as never,
    { getOwner: async () => owner } as never,
    enUsMockApi
  )
}
