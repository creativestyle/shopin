import type { Cart } from '@commercetools/platform-sdk'
import type { CartResponse } from '@core/contracts/cart/cart'

/**
 * The shop's mapper hooks (`commercetools({ mappers })`, docs/extending.md). Each runs after the built-in
 * mapper, gets the commercetools resource and the mapped contract, and returns the contract with the shop's
 * own fields.
 */
export interface CommercetoolsMappers {
  /** Every cart response: `cart` is the commercetools Cart as returned (custom fields under `cart.custom`). */
  cart?: (
    cart: Cart,
    mapped: CartResponse
  ) => CartResponse & Record<string, unknown>
}

/** The hooks as the ports receive them (a Nest provider of the commerce and search ports). */
export abstract class MapperHooks implements CommercetoolsMappers {
  abstract readonly cart?: CommercetoolsMappers['cart']
}
