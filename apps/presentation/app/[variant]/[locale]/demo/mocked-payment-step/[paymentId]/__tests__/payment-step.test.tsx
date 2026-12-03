import { render } from '@testing-library/react'
import { PaymentStep } from '../payment-step'

const mockAuthorizeDemoPayment = jest.fn()
const mockPaymentPage = jest.fn((_props: unknown) => null)

jest.mock('@/features/checkout/checkout-use-authorize-demo-payment', () => ({
  useAuthorizeDemoPayment: () => ({
    authorizeDemoPayment: mockAuthorizeDemoPayment,
  }),
}))

describe('PaymentStep', () => {
  it("hands Pay Now to the psp's payment page", () => {
    render(
      <PaymentStep PaymentPage={(props: unknown) => mockPaymentPage(props)} />
    )

    expect(mockPaymentPage).toHaveBeenCalledWith({
      onPayNow: mockAuthorizeDemoPayment,
    })
  })
})
