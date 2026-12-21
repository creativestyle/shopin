import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AddressStepForm } from '../components/address-step/address-step-form'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { stubObservers } from '@/test-utils/observers'

jest.mock('@/features/customer/customer-use-customer', () => ({
  useCustomer: () => ({ isLoggedIn: false }),
}))
jest.mock('@/features/store-config/store-config-provider', () => ({
  useStoreConfig: () => ({ storeConfig: { projectCountries: ['DE', 'US'] } }),
}))
jest.mock('@/features/cart/cart-use-cart', () => ({
  useCart: () => ({ cart: null }),
}))
jest.mock(
  '@/features/customer/customer-use-customer-address-operations',
  () => ({
    useCustomerAddressOperations: () => ({
      handleAddAddress: jest.fn(),
      isAddAddressPending: false,
    }),
  })
)
jest.mock('../components/checkout-steps-frame/use-checkout-navigation', () => ({
  useCheckoutNavigation: () => ({ handleNextStep: jest.fn() }),
}))
jest.mock(
  '../components/checkout-steps-frame/use-checkout-button-label',
  () => ({ useCheckoutButtonLabel: () => 'Continue' })
)

stubObservers()

function renderBillingForm() {
  return render(
    <AddressStepForm
      stepId='billing'
      addressType='billing'
      onSetAddress={jest.fn()}
      isSetAddressPending={false}
      getCartAddress={(cart) => cart?.billingAddress}
      getDefaultFlag={(data) => data}
    />
  )
}

describe('AddressStepForm', () => {
  it('has no accessibility violations when empty', async () => {
    const { container } = renderBillingForm()

    await expectNoAxeViolations(container)
  })

  it('has no accessibility violations with its errors shown', async () => {
    const { container } = renderBillingForm()

    await userEvent.click(screen.getByRole('button', { name: /Continue/ }))
    await screen.findAllByRole('alert')

    await expectNoAxeViolations(container)
  })
})
