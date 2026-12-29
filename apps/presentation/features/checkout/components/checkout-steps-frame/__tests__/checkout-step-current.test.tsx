import { useState } from 'react'
import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { addToast } from '@/components/ui/toast'
import { cartKeys } from '@/features/cart/cart-keys'
import { renderInLocale, type TestLocale } from '@/test-utils/intl'
import { useInitiatePayment } from '../../../hooks/use-initiate-payment'
import { CheckoutIncompleteRefusal } from '../../../lib/checkout-bff-service'
import { ShippingSplitRefusal } from '../../../shipping-split-error'
import { CheckoutStepCurrent } from '../checkout-step-current'
import { CHECKOUT_STEPS, type CheckoutStepId } from '../checkout-steps-config'

jest.unmock('next-intl')
jest.mock('@/lib/navigation', () => ({ useRouter: jest.fn() }))
jest.mock('@/components/ui/toast', () => ({ addToast: jest.fn() }))

const mockService = { initiatePayment: jest.fn(), getCart: jest.fn() }
jest.mock('../../../hooks/use-checkout-service', () => ({
  useCheckoutService: () => ({ checkoutService: mockService }),
}))
jest.mock('@/features/cart/hooks/use-cart-service', () => ({
  useCartService: () => ({ cartService: mockService }),
}))

const stepOf = (id: CheckoutStepId) =>
  CHECKOUT_STEPS.find((step) => step.id === id)!

/** Starts payment; once refused, the step takes its place, as after the redirect. */
function Checkout({ step }: { step: CheckoutStepId }) {
  const { handleInitiatePayment } = useInitiatePayment()
  const [refused, setRefused] = useState(false)
  const pay = async () => setRefused(!(await handleInitiatePayment()))
  return refused ? (
    <CheckoutStepCurrent step={stepOf(step)} />
  ) : (
    <button onClick={pay}>Pay</button>
  )
}

const empty = { itemCount: 1 }
const addressed = { ...empty, shippingAddress: {} }
const complete = { ...addressed, shippingInfo: { shippingMethodId: 'dhl' } }
const line = { lineItemId: 'line-1', quantity: 1 }
const split = (...lines: object[]) => ({
  ...empty,
  lineItems: [{ id: 'line-1', quantity: 1 }],
  shippingSplit: [{ key: 'home', lines }],
})
const splitRefusal = new ShippingSplitRefusal('missingShippingMethod')
const lacks = (...missing: CheckoutIncompleteRefusal['missing']) =>
  new CheckoutIncompleteRefusal(missing)

let frame: FrameRequestCallback
const nextFrame = () => act(() => frame(0))
/** The query cache tells its views in a timeout. */
const setCart = (client: QueryClient, cart: object) =>
  act(async () => {
    client.setQueryData(cartKeys.all, cart)
    await new Promise((resolve) => setTimeout(resolve))
  })

async function refuse(
  error: Error,
  cart: object,
  locale: TestLocale = 'en',
  step: CheckoutStepId = 'deliveryMethod'
) {
  mockService.initiatePayment.mockRejectedValue(error)
  mockService.getCart.mockResolvedValue(cart)
  const client = new QueryClient()
  client.setQueryData(cartKeys.all, cart)
  const ui = <Checkout step={step} />
  renderInLocale(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>,
    locale
  )
  await userEvent.click(screen.getByRole('button'))
  return { status: await screen.findByRole('status'), client }
}

describe('CheckoutStepCurrent after a refused payment start', () => {
  beforeEach(() => {
    jest.mocked(addToast).mockReset()
    Element.prototype.scrollIntoView = jest.fn()
    jest
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((run) => ((frame = run), 0))
  })

  it.each([
    ['a missing step', lacks('shippingMethod')],
    ['an incomplete split', new ShippingSplitRefusal('missingShippingMethod')],
  ])('says %s once it has focus, until it is done', async (_, error) => {
    const { status, client } = await refuse(error, addressed)
    expect(screen.getByRole('region')).toHaveFocus()
    expect(status).toBeEmptyDOMElement()
    nextFrame()
    expect(status).toHaveTextContent(/delivery/i)
    expect(addToast).not.toHaveBeenCalled()

    mockService.getCart.mockResolvedValue(complete)
    await act(() => client.invalidateQueries())
    await waitFor(() => {
      nextFrame()
      expect(status).toBeEmptyDOMElement()
    })
  })

  it('leaves it to a toast when the cart leads to no step', async () => {
    await refuse(lacks('shippingMethod'), complete)
    expect(addToast).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['en', addressed, 'this checkout step first: Delivery Method.'],
    ['en', empty, 'these checkout steps first: Shipping Address and Delivery'],
    ['de', addressed, 'diesen Schritt ab: Lieferart.'],
    ['de', empty, 'diese Schritte ab: Versandadresse und Lieferart'],
  ] as const)('counts the open steps (%s, %j)', async (locale, cart, text) => {
    const error = lacks('shippingAddress', 'shippingMethod')
    const { status } = await refuse(error, cart, locale)
    nextFrame()
    expect(status).toHaveTextContent(text)
  })

  it.each([
    ['shipping', 'a complete step', lacks('shippingMethod'), addressed],
    ['shipping', 'a split without a method', splitRefusal, split(line)],
  ] as const)('keeps the %s step quiet: %s', async (step, _, error, cart) => {
    const { status } = await refuse(error, cart, 'en', step)
    nextFrame()
    expect(status).toBeEmptyDOMElement()
  })

  it.each([
    ['billing', 'its address is missing', lacks('shippingMethod'), addressed],
    ['shipping', 'a split has unassigned items', splitRefusal, split()],
    ['deliveryMethod', 'a split has no method', splitRefusal, split(line)],
  ] as const)('speaks on the %s step: %s', async (step, _, error, cart) => {
    const { status } = await refuse(error, cart, 'en', step)
    nextFrame()
    expect(status).toHaveTextContent(/delivery/i)
  })

  it('empties the notice at once on a step just completed, with another still missing', async () => {
    const error = lacks('shippingAddress', 'shippingMethod')
    const { status, client } = await refuse(error, empty, 'en', 'shipping')
    nextFrame()
    expect(status).toHaveTextContent('these checkout steps')

    await setCart(client, addressed)
    expect(status).toBeEmptyDOMElement()
    nextFrame()
    expect(status).toBeEmptyDOMElement()
  })

  it('forgets the refusal once the step is done: incomplete again, it says nothing', async () => {
    const { status, client } = await refuse(lacks('shippingMethod'), addressed)
    nextFrame()
    expect(status).toHaveTextContent(/delivery/i)

    for (const cart of [complete, addressed]) {
      await setCart(client, cart)
      nextFrame()
      expect(status).toBeEmptyDOMElement()
    }
  })
})
