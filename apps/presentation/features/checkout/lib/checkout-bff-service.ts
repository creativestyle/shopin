import {
  CartResponseSchema,
  type CartResponse,
  SetBillingAddressRequestSchema,
  SetShippingAddressRequestSchema,
  SetShippingSplitRequestSchema,
  SetSplitShippingMethodRequestSchema,
  type SetShippingSplitRequest,
  type SetSplitShippingMethodRequest,
} from '@core/contracts/cart/cart'
import type { AddressBase } from '@core/contracts/address/address-base'
import {
  CheckoutIncompleteResponseSchema,
  PaymentMethodsResponseSchema,
  PaymentReturnResponseSchema,
  SetPaymentMethodRequestSchema,
  type CheckoutIncompleteResponse,
  type PaymentMethodsResponse,
  type PaymentReturnRequest,
  type PaymentReturnResponse,
  type SetPaymentMethodRequest,
} from '@core/contracts/cart/payment-method'
import {
  ShippingMethodsResponseSchema,
  SetShippingMethodRequestSchema,
  type ShippingMethodsResponse,
  type SetShippingMethodRequest,
} from '@core/contracts/cart/shipping-method'
import { BaseService } from '@/lib/bff/services/base-service'
import { toPromoCodeError } from '@/features/cart/promo-code-error'
import { throwShippingSplitError } from '../shipping-split-error'
import { throwPaymentMethodNotOfferedError } from '../payment-method-not-offered-error'
import { throwQuantityAboveStockError } from '../quantity-above-stock-error'

/** Payment refused to start while the cart lacks an address, a delivery method or a payment method. */
export class CheckoutIncompleteRefusal extends Error {
  constructor(
    readonly missing: CheckoutIncompleteResponse['details']['missing']
  ) {
    super(`Payment refused: checkout lacks ${missing.join(', ')}`)
    this.name = 'CheckoutIncompleteRefusal'
  }
}

/**
 * Service for checkout operations (shipping, addresses, payment).
 * Owned by the checkout feature.
 */
export class CheckoutService extends BaseService {
  /**
   * Get available shipping methods
   */
  async getShippingMethods(
    splitKey?: string
  ): Promise<ShippingMethodsResponse> {
    const data = await this.get<ShippingMethodsResponse>(
      splitKey === undefined
        ? '/cart/shipping-methods'
        : `/cart/shipping-methods?splitKey=${encodeURIComponent(splitKey)}`
    )
    return ShippingMethodsResponseSchema.parse(data)
  }

  /** Custom onError: a 400's reason (overAssigned, noShippingMethod, notSplittable) says what to fix. */
  async setShippingSplit(
    request: SetShippingSplitRequest
  ): Promise<CartResponse> {
    const data = await this.put<CartResponse>(
      '/cart/shipping-split',
      SetShippingSplitRequestSchema.parse(request),
      { onError: throwShippingSplitError }
    )
    return CartResponseSchema.parse(data)
  }

  async setSplitShippingMethod(
    request: SetSplitShippingMethodRequest
  ): Promise<CartResponse> {
    const data = await this.put<CartResponse>(
      '/cart/shipping-split/method',
      SetSplitShippingMethodRequestSchema.parse(request)
    )
    return CartResponseSchema.parse(data)
  }

  async removeShippingSplit(): Promise<CartResponse> {
    const data = await this.delete<CartResponse>('/cart/shipping-split')
    return CartResponseSchema.parse(data)
  }

  /**
   * Set shipping method for checkout
   */
  async setShippingMethod(
    request: SetShippingMethodRequest
  ): Promise<CartResponse> {
    const validatedRequest = SetShippingMethodRequestSchema.parse(request)
    const data = await this.put<CartResponse>(
      '/cart/shipping-method',
      validatedRequest
    )
    return CartResponseSchema.parse(data)
  }

  /**
   * Set shipping address for checkout
   */
  async setShippingAddress(request: AddressBase): Promise<CartResponse> {
    const validatedRequest = SetShippingAddressRequestSchema.parse(request)
    const data = await this.put<CartResponse>(
      '/cart/shipping-address',
      validatedRequest
    )
    return CartResponseSchema.parse(data)
  }

  /**
   * Set billing address for checkout
   */
  async setBillingAddress(request: AddressBase): Promise<CartResponse> {
    const validatedRequest = SetBillingAddressRequestSchema.parse(request)
    const data = await this.put<CartResponse>(
      '/cart/billing-address',
      validatedRequest
    )
    return CartResponseSchema.parse(data)
  }

  /**
   * Get available payment methods
   */
  async getPaymentMethods(): Promise<PaymentMethodsResponse> {
    const data = await this.get<PaymentMethodsResponse>('/payment/methods')
    return PaymentMethodsResponseSchema.parse(data)
  }

  /**
   * Set payment method for checkout
   */
  async setPaymentMethod(
    request: SetPaymentMethodRequest
  ): Promise<CartResponse> {
    const validatedRequest = SetPaymentMethodRequestSchema.parse(request)
    const data = await this.put<CartResponse>(
      '/payment/method',
      validatedRequest
    )
    return CartResponseSchema.parse(data)
  }

  /** Starts payment for the shopper's own cart (the BFF reads it from the session) and gets the provider's link. */
  async initiatePayment(): Promise<{ paymentLink: string }> {
    return await this.post<{ paymentLink: string }>(
      '/payment/initiate',
      {},
      {
        // 400 with a code's reason: the code stopped applying; with a split's reason: a quantity or address is
        // incomplete; quantityAboveStock: lines ask for more than their stock; paymentMethodNotOffered: the chosen
        // method is not offered for the cart (any more); checkoutIncomplete: a step is not done. Any other error: the
        // default handling.
        onError: async (response) => {
          if (response.status !== 400) {
            return undefined
          }
          await throwQuantityAboveStockError(response.clone())
          await throwPaymentMethodNotOfferedError(response.clone())
          await throwShippingSplitError(response.clone())
          const incomplete = CheckoutIncompleteResponseSchema.safeParse(
            await response
              .clone()
              .json()
              .catch(() => undefined)
          )
          if (incomplete.success) {
            throw new CheckoutIncompleteRefusal(incomplete.data.details.missing)
          }
          const error = await toPromoCodeError(response.clone())
          if (error.reason) {
            throw error
          }
          return undefined
        },
      }
    )
  }

  /** Back from the provider: the payment's state; paid means its order exists. */
  async returnPayment(
    request: PaymentReturnRequest
  ): Promise<PaymentReturnResponse> {
    return PaymentReturnResponseSchema.parse(
      await this.post<PaymentReturnResponse>('/payment/return', request)
    )
  }
}
