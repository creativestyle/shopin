import type { StoreConfigResponse } from '@core/contracts/store-config/store-config'
import { offersSignIn } from '../store-config-utils'

describe('offersSignIn', () => {
  it('follows the store config', () => {
    expect(offersSignIn({ signIn: true })).toBe(true)
    expect(offersSignIn({ signIn: false })).toBe(false)
  })

  it('keeps sign-in for a store config cached before it said whether the shop has any', () => {
    const cached = {} as Pick<StoreConfigResponse, 'signIn'>

    expect(offersSignIn(cached)).toBe(true)
  })
})
