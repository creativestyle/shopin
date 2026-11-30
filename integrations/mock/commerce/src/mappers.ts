import type { CartResponse } from '@core/contracts/cart/cart'
import { cartFields } from './services/cart.service'
import type { MockOptions } from './options'

type Mappers = NonNullable<MockOptions['mappers']>

const isCart = (value: unknown): value is CartResponse =>
  typeof value === 'object' &&
  value !== null &&
  Array.isArray((value as CartResponse).lineItems) &&
  typeof (value as CartResponse).id === 'string'

/** Every method of `service` whose result is a cart returns `map(cart)` instead. */
function mapResults<T extends object>(
  service: T,
  map: (cart: CartResponse) => CartResponse
): T {
  return new Proxy(service, {
    get(target, key) {
      const value = Reflect.get(target, key)
      if (typeof value !== 'function') {
        return value
      }
      return async (...args: unknown[]) => {
        const result = await value.apply(target, args)
        return isCart(result) ? map(result) : result
      }
    },
  })
}

/**
 * The commerce services with the shop's mapper hooks applied after the built-in mapping: carts (from the
 * cart and the payment-method services).
 */
export function withMappers<
  T extends {
    cartService: object
    cartPaymentService: object
  },
>(commerce: T, mappers: Mappers = {}): T {
  const { cart } = mappers
  const out = { ...commerce }
  if (cart) {
    const map = (mapped: CartResponse) =>
      cart(
        { ...mapped, custom: { fields: { ...cartFields.get(mapped.id) } } },
        mapped
      )
    out.cartService = mapResults(commerce.cartService, map)
    out.cartPaymentService = mapResults(commerce.cartPaymentService, map)
  }
  return out
}
