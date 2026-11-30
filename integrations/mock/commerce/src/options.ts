import type { CartResponse } from '@core/contracts/cart/cart'

/** A mock cart as the mock platform holds it: the cart plus its custom fields (like a platform's custom type). */
export type MockCart = CartResponse & {
  custom: { fields: Record<string, unknown> }
}

export interface MockOptions {
  /**
   * The shop's mapper hooks (docs/extending.md): each runs after the built-in mapper, gets the mock platform's
   * record and the mapped contract, and returns the contract with the shop's own fields.
   */
  mappers?: {
    cart?: (
      cart: MockCart,
      mapped: CartResponse
    ) => CartResponse & Record<string, unknown>
  }
}
