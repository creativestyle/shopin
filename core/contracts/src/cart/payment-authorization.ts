import type { CartResponse } from './cart'

const PAID_TRANSACTION_TYPES = ['Authorization', 'Charge']

/** True when one of the cart's payments covers the cart total with a successful authorization or charge. */
export function isCartPaymentAuthorized(
  cart: Pick<CartResponse, 'paymentInfo' | 'grandTotal' | 'currency'>
): boolean {
  const total = cart.grandTotal.regularPriceInCents
  return (cart.paymentInfo?.payments ?? []).some((payment) => {
    const transactions = (payment.transactions ?? []).filter(
      (transaction) => transaction.state === 'Success'
    )
    if (transactions.some(({ type }) => type === 'CancelAuthorization')) {
      return false
    }
    return transactions.some(
      ({ type, amount }) =>
        PAID_TRANSACTION_TYPES.includes(type) &&
        amount.currencyCode === cart.currency &&
        amount.centAmount >= total
    )
  })
}
