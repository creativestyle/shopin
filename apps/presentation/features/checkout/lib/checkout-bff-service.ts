import {
  PaymentReturnRequestSchema,
  PaymentReturnResponseSchema,
  type PaymentReturnRequest,
  type PaymentReturnResponse,
} from '@core/contracts/cart/payment-method'
import {
  type CartResponse,
  SetBillingAddressRequestSchema,
  SetShippingAddressRequestSchema,
} from '@core/contracts/cart/cart'
import type { AddressBase } from '@core/contracts/address/address-base'
import { Contracts } from '@/lib/contracts'
import {
  PaymentMethodsResponseSchema,
  SetPaymentMethodRequestSchema,
  type PaymentMethodsResponse,
  type SetPaymentMethodRequest,
} from '@core/contracts/cart/payment-method'
import {
  ShippingMethodsResponseSchema,
  SetShippingMethodRequestSchema,
  type ShippingMethodsResponse,
  type SetShippingMethodRequest,
} from '@core/contracts/cart/shipping-method'
import { BaseService } from '@/lib/bff/services/base-service'

/**
 * Service for checkout operations (shipping, addresses, payment).
 * Owned by the checkout feature.
 */
export class CheckoutService extends BaseService {
  /**
   * Get available shipping methods
   */
  async getShippingMethods(): Promise<ShippingMethodsResponse> {
    const data = await this.get<ShippingMethodsResponse>(
      '/cart/shipping-methods'
    )
    return ShippingMethodsResponseSchema.parse(data)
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
    return Contracts.cart.parse(data)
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
    return Contracts.cart.parse(data)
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
    return Contracts.cart.parse(data)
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
    return Contracts.cart.parse(data)
  }

  /**
   * Initiate payment and get payment link
   */
  async initiatePayment(cartId: string): Promise<{ paymentLink: string }> {
    const data = await this.post<{ paymentLink: string }>('/payment/initiate', {
      cartId,
    })
    return data
  }

  /**
   * The payment provider sent the shopper back: the BFF asks the payment integration for the result and creates
   * the order only for a paid or authorized payment of this shopper's cart.
   */
  async completePaymentReturn(
    request: PaymentReturnRequest
  ): Promise<PaymentReturnResponse> {
    const data = await this.post<PaymentReturnResponse>(
      '/payment/return',
      PaymentReturnRequestSchema.parse(request)
    )
    return PaymentReturnResponseSchema.parse(data)
  }
}
