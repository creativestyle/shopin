import {
  CartFieldValueSchema,
  type CartFieldHooks,
} from '@core/contracts/cart/cart'
import type { CartApiResponse } from './schemas/cart'

/** Key of the cart custom Type in the commercetools project that holds the cart fields. */
export const CART_TYPE_KEY = 'shopin-cart'

/**
 * The shop's cart fields. Name a field of the `CART_TYPE_KEY` Type in `writable` to let the shopper set it;
 * add read-only fields in `read` from any part of the commercetools cart.
 */
export const cartFields: CartFieldHooks<CartApiResponse> = {
  writable: [],
  read: (cart) =>
    Object.fromEntries(
      cartFields.writable.flatMap((name) => {
        const value = CartFieldValueSchema.safeParse(
          cart.custom?.fields?.[name]
        )
        return value.success ? [[name, value.data]] : []
      })
    ),
}
