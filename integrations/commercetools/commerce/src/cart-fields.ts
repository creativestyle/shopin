import {
  CartFieldValueSchema,
  type CartFieldHooks,
} from '@core/contracts/cart/cart'
import { CART_WRITABLE_FIELDS } from '@integrations/commercetools-core'
import type { CartApiResponse } from './schemas/cart'

/** Key of the cart custom Type in the commercetools project that holds the cart fields. */
export const CART_TYPE_KEY = 'shopin-cart'

/**
 * The shop's cart fields. Name a field of the `CART_TYPE_KEY` Type in `CART_WRITABLE_FIELDS`
 * (`@integrations/commercetools-core`) to let the shopper set it; add read-only fields in `read` from any part of the
 * commercetools cart.
 */
export const cartFields: CartFieldHooks<CartApiResponse> = {
  // A getter, so the field list the BFF accepts and the one the client's scopes are asked for cannot drift apart
  get writable() {
    return CART_WRITABLE_FIELDS
  },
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
