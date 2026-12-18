/**
 * Checkout query and mutation keys. Single source of truth for checkout-related keys in React Query.
 */

export const checkoutKeys = {
  all: ['checkout'] as const,
  mutations: {
    setAddress: () => [...checkoutKeys.all, 'mutations', 'setAddress'] as const,
    setShippingMethod: () =>
      [...checkoutKeys.all, 'mutations', 'setShippingMethod'] as const,
    setShippingSplit: () =>
      [...checkoutKeys.all, 'mutations', 'setShippingSplit'] as const,
    removeShippingSplit: () =>
      [...checkoutKeys.all, 'mutations', 'removeShippingSplit'] as const,
    setPaymentMethod: () =>
      [...checkoutKeys.all, 'mutations', 'setPaymentMethod'] as const,
    initiatePayment: () =>
      [...checkoutKeys.all, 'mutations', 'initiatePayment'] as const,
  },
}

export const shippingMethodsKeys = {
  all: [...checkoutKeys.all, 'shippingMethods'] as const,
  // One address's methods of a split cart
  forSplit: (splitKey: string) =>
    [...shippingMethodsKeys.all, splitKey] as const,
}

export const paymentMethodsKeys = {
  all: [...checkoutKeys.all, 'paymentMethods'] as const,
}
