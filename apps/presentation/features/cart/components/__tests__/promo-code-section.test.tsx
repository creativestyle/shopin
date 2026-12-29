import type { ComponentProps } from 'react'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type {
  CartResponse,
  DiscountCodeResponse,
} from '@core/contracts/cart/cart'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { PromoCodeSection } from '../promo-code-section'

const mockApplyCode = jest.fn()
const mockRemoveCode = jest.fn()
const mockClearFeedback = jest.fn()
let mockFeedback: {
  type: 'success' | 'error'
  message: string
  cart?: CartResponse
} | null = null
let mockIsApplying = false

jest.mock('next-intl', () => ({
  useTranslations:
    (namespace?: string) => (key: string, values?: Record<string, string>) => {
      const fullKey = namespace ? `${namespace}.${key}` : key
      return values ? `${fullKey}:${Object.values(values).join(',')}` : fullKey
    },
}))

jest.mock('../../hooks/use-promo-code', () => ({
  usePromoCode: () => ({
    applyCode: mockApplyCode,
    removeCode: mockRemoveCode,
    isApplying: mockIsApplying,
    isRemoving: false,
    feedback: mockFeedback,
    clearFeedback: mockClearFeedback,
  }),
}))

function cartOf(overrides: Partial<CartResponse> = {}): CartResponse {
  const eur = { regularPriceInCents: 1000, currency: 'EUR' }
  return {
    id: 'cart-1',
    lineItems: [],
    subtotal: eur,
    grandTotal: eur,
    currency: 'EUR',
    itemCount: 1,
    ...overrides,
  }
}

const cart = cartOf()

function section(props: Partial<ComponentProps<typeof PromoCodeSection>> = {}) {
  return (
    <PromoCodeSection
      label='Promo code'
      cart={cart}
      {...props}
    />
  )
}

async function openSection(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Promo code' }))
}

// The open section's content, with the success line; the stale code's region sits outside it
function sectionContent() {
  return within(screen.getByRole('region', { name: 'Promo code' }))
}

const workingCode: DiscountCodeResponse = {
  id: 'dc-1',
  code: 'OVER100',
  applied: true,
}
const staleCode: DiscountCodeResponse = {
  id: 'dc-1',
  code: 'OVER100',
  applied: false,
  reason: 'notApplicable',
}
const staleMessage =
  'cart.promoCode.errors.notApplicable cart.promoCode.notApplied:OVER100'

function announced(text: string) {
  return screen.queryByText(text, { selector: '[role="status"]' })
}

describe('PromoCodeSection', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockFeedback = null
    mockIsApplying = false
    mockApplyCode.mockResolvedValue({ success: true, data: {} })
    mockRemoveCode.mockResolvedValue({ success: true, data: {} })
  })

  afterEach(() => jest.useRealTimers())

  it('renders a labelled input and an apply button', async () => {
    const user = userEvent.setup()
    render(section())
    await openSection(user)

    expect(
      screen.getByRole('textbox', { name: 'cart.promoCode.label' })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'cart.promoCode.apply' })
    ).toBeInTheDocument()
  })

  it('applies a trimmed code on submit', async () => {
    const user = userEvent.setup()
    render(section())
    await openSection(user)

    await user.type(
      screen.getByRole('textbox', { name: 'cart.promoCode.label' }),
      '  SAVE10  '
    )
    await user.click(
      screen.getByRole('button', { name: 'cart.promoCode.apply' })
    )

    expect(mockApplyCode).toHaveBeenCalledWith({ code: 'SAVE10' })
  })

  it('clears the input after the code is applied', async () => {
    const user = userEvent.setup()
    render(section())
    await openSection(user)
    const input = screen.getByRole('textbox', { name: 'cart.promoCode.label' })

    await user.type(input, 'SAVE10{Enter}')

    await waitFor(() => expect(input).toHaveValue(''))
  })

  it('keeps the typed code after a rejected apply so it can be corrected', async () => {
    mockApplyCode.mockResolvedValue({ success: false, error: new Error() })
    const user = userEvent.setup()
    render(section())
    await openSection(user)
    const input = screen.getByRole('textbox', { name: 'cart.promoCode.label' })

    await user.type(input, 'SAVE1{Enter}')

    expect(mockApplyCode).toHaveBeenCalledWith({ code: 'SAVE1' })
    expect(input).toHaveValue('SAVE1')
  })

  it('clears the error once the shopper edits the code', async () => {
    mockFeedback = { type: 'error', message: 'This code is not valid.' }
    const user = userEvent.setup()
    render(section())
    await openSection(user)

    await user.type(
      screen.getByRole('textbox', { name: 'cart.promoCode.label' }),
      'S'
    )

    expect(mockClearFeedback).toHaveBeenCalled()
  })

  it('submits on Enter so the form is keyboard-operable', async () => {
    const user = userEvent.setup()
    render(section())
    await openSection(user)

    await user.type(
      screen.getByRole('textbox', { name: 'cart.promoCode.label' }),
      'SAVE10{Enter}'
    )

    expect(mockApplyCode).toHaveBeenCalledWith({ code: 'SAVE10' })
  })

  it('keeps apply disabled while the input is empty', async () => {
    const user = userEvent.setup()
    render(section())
    await openSection(user)

    expect(
      screen.getByRole('button', { name: 'cart.promoCode.apply' })
    ).toBeDisabled()
  })

  // Opens without interaction when a code is applied, so the active discount is visible.
  it('shows the applied code and a remove control instead of the input', async () => {
    const user = userEvent.setup()
    render(
      section({ appliedCodes: [{ id: 'dc-1', code: 'SAVE10', applied: true }] })
    )

    expect(
      screen.getByText('cart.promoCode.applied:SAVE10')
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('textbox', { name: 'cart.promoCode.label' })
    ).not.toBeInTheDocument()

    await user.click(
      screen.getByRole('button', {
        name: 'cart.promoCode.removeAriaLabel:SAVE10',
      })
    )
    expect(mockRemoveCode).toHaveBeenCalledWith({ discountCodeId: 'dc-1' })
  })

  it('announces an error via an alert region', async () => {
    mockFeedback = {
      type: 'error',
      message: 'This promo code is not valid at this time.',
    }
    const user = userEvent.setup()
    render(section())
    await openSection(user)

    expect(screen.getByRole('alert')).toHaveTextContent(
      'This promo code is not valid at this time.'
    )
  })

  it('announces success via a status region', async () => {
    mockFeedback = { type: 'success', message: 'Promo code applied.', cart }
    const user = userEvent.setup()
    render(section())
    await openSection(user)

    expect(sectionContent().getByRole('status')).toHaveTextContent(
      'Promo code applied.'
    )
  })

  it('drops the success message once the cart version changes', async () => {
    const applied = cartOf({ version: 3 })
    mockFeedback = {
      type: 'success',
      message: 'Promo code applied.',
      cart: applied,
    }
    const user = userEvent.setup()
    const { rerender } = render(section({ cart: applied }))
    await openSection(user)
    expect(sectionContent().getByRole('status')).toHaveTextContent(
      'Promo code applied.'
    )

    rerender(section({ cart: { ...applied } }))
    expect(sectionContent().getByRole('status')).toHaveTextContent(
      'Promo code applied.'
    )

    rerender(section({ cart: cartOf({ version: 4 }) }))
    expect(sectionContent().getByRole('status')).toBeEmptyDOMElement()
  })

  it('drops the success message for another cart with the same version, as after a login', async () => {
    const applied = cartOf({ version: 3 })
    mockFeedback = {
      type: 'success',
      message: 'Promo code applied.',
      cart: applied,
    }
    const user = userEvent.setup()
    const { rerender } = render(section({ cart: applied }))
    await openSection(user)
    expect(sectionContent().getByRole('status')).toHaveTextContent(
      'Promo code applied.'
    )

    rerender(section({ cart: cartOf({ id: 'cart-2', version: 3 }) }))
    expect(sectionContent().getByRole('status')).toBeEmptyDOMElement()
  })

  it('drops the success message once the cart changes, for a cart without versions', async () => {
    const applied = cartOf()
    mockFeedback = {
      type: 'success',
      message: 'Promo code applied.',
      cart: applied,
    }
    const user = userEvent.setup()
    const { rerender } = render(section({ cart: applied }))
    await openSection(user)
    expect(sectionContent().getByRole('status')).toHaveTextContent(
      'Promo code applied.'
    )

    rerender(section({ cart: applied }))
    expect(sectionContent().getByRole('status')).toHaveTextContent(
      'Promo code applied.'
    )

    rerender(section({ cart: cartOf({ itemCount: 2 }) }))
    expect(sectionContent().getByRole('status')).toBeEmptyDOMElement()
  })

  it('waits for the cart the success message describes', async () => {
    mockFeedback = {
      type: 'success',
      message: 'Promo code applied.',
      cart: cartOf(),
    }
    const user = userEvent.setup()
    render(section({ cart: cartOf() }))
    await openSection(user)

    expect(sectionContent().getByRole('status')).toBeEmptyDOMElement()
  })

  it('shows no status icon on a rejected code, only the red border and message', async () => {
    mockFeedback = { type: 'error', message: 'This code is not valid.' }
    const user = userEvent.setup()
    render(section())
    await openSection(user)

    const input = screen.getByRole('textbox', { name: 'cart.promoCode.label' })
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input.parentElement?.querySelector('svg')).not.toBeInTheDocument()
  })

  it('links the error message to the input', async () => {
    mockFeedback = {
      type: 'error',
      message: 'This promo code is not valid at this time.',
    }
    const user = userEvent.setup()
    render(section())
    await openSection(user)

    expect(
      screen.getByRole('textbox', { name: 'cart.promoCode.label' })
    ).toHaveAccessibleDescription('This promo code is not valid at this time.')
  })

  it('keeps the input focusable while a code is being applied', async () => {
    mockIsApplying = true
    const user = userEvent.setup()
    render(section())
    await openSection(user)

    const input = screen.getByRole('textbox', { name: 'cart.promoCode.label' })
    expect(input).not.toBeDisabled()
    expect(input).toHaveAttribute('readonly')
  })

  it('shows a code that no longer applies, with a remove control', async () => {
    render(
      section({
        appliedCodes: [{ id: 'dc-1', code: 'SAVE10', applied: false }],
      })
    )

    expect(
      screen.getByText('cart.promoCode.notApplied:SAVE10')
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', {
        name: 'cart.promoCode.removeAriaLabel:SAVE10',
      })
    ).toBeInTheDocument()
  })

  it('reopens a collapsed section when the code stops applying', async () => {
    const user = userEvent.setup()
    const { rerender } = render(section({ appliedCodes: [workingCode] }))
    await openSection(user)

    rerender(section({ appliedCodes: [staleCode] }))

    expect(sectionContent().getByText(staleMessage)).toBeInTheDocument()
    expect(
      screen.getByRole('button', {
        name: 'cart.promoCode.removeAriaLabel:OVER100',
      })
    ).toBeInTheDocument()
  })

  it('announces once why the code stopped applying when a cart refresh turns it stale', () => {
    const { rerender } = render(
      section({ cart: cartOf({ version: 1 }), appliedCodes: [workingCode] })
    )

    rerender(
      section({ cart: cartOf({ version: 2 }), appliedCodes: [staleCode] })
    )

    const announcement = screen.getByText(staleMessage, {
      selector: '[role="status"]',
    })
    expect(announcement).toBeInTheDocument()

    const changes = new MutationObserver(() => {})
    changes.observe(announcement, {
      childList: true,
      characterData: true,
      subtree: true,
    })
    rerender(
      section({ cart: cartOf({ version: 3 }), appliedCodes: [staleCode] })
    )
    expect(changes.takeRecords()).toEqual([])
    expect(announced(staleMessage)).toBe(announcement)
    changes.disconnect()
  })

  it('announces it from a region mounted before the change, also with the section collapsed', async () => {
    const user = userEvent.setup()
    const { rerender } = render(
      section({ cart: cartOf({ version: 1 }), appliedCodes: [workingCode] })
    )
    // Open with a code: the click collapses it, unmounting the content
    await openSection(user)
    const region = screen.getByRole('status')
    expect(region).toBeEmptyDOMElement()

    rerender(
      section({ cart: cartOf({ version: 2 }), appliedCodes: [staleCode] })
    )

    expect(region).toHaveTextContent(staleMessage)
  })

  it('announces it while a dialog hides the rest of the page', () => {
    const page = (code: DiscountCodeResponse) => (
      <>
        {section({ appliedCodes: [code] })}
        <Sheet open>
          <SheetContent aria-describedby={undefined}>
            <SheetTitle>Menu</SheetTitle>
          </SheetContent>
        </Sheet>
      </>
    )
    const { rerender } = render(page(workingCode))

    rerender(page(staleCode))

    expect(
      screen.getAllByRole('status').map((region) => region.textContent)
    ).toContain(staleMessage)
  })

  it('empties the hidden copy once spoken, leaving the reason in its row', () => {
    jest.useFakeTimers()
    const { rerender } = render(section({ appliedCodes: [workingCode] }))
    rerender(section({ appliedCodes: [staleCode] }))
    expect(announced(staleMessage)).toBeInTheDocument()

    act(() => jest.runOnlyPendingTimers())

    expect(announced(staleMessage)).not.toBeInTheDocument()
    expect(sectionContent().getByText(staleMessage)).toBeInTheDocument()
    rerender(
      section({ cart: cartOf({ version: 2 }), appliedCodes: [staleCode] })
    )
    expect(announced(staleMessage)).not.toBeInTheDocument()
  })

  it('does not announce a code already stale on load, however often the cart renders', () => {
    const { rerender } = render(section({ appliedCodes: [staleCode] }))

    rerender(
      section({ cart: cartOf({ version: 2 }), appliedCodes: [staleCode] })
    )

    expect(
      screen.getAllByRole('status').map((region) => region.textContent)
    ).toEqual(['', ''])
  })

  it('announces the code again when it stops applying a second time', () => {
    const { rerender } = render(section({ appliedCodes: [workingCode] }))
    rerender(section({ appliedCodes: [staleCode] }))

    rerender(section({ appliedCodes: [workingCode] }))
    expect(announced(staleMessage)).not.toBeInTheDocument()

    rerender(section({ appliedCodes: [staleCode] }))
    expect(announced(staleMessage)).toBeInTheDocument()
  })

  it('keeps the section open and focuses the input after a stale code is removed', async () => {
    const user = userEvent.setup()
    const stale = [
      { id: 'dc-1', code: 'OVER100', applied: false, reason: 'notApplicable' },
    ] as const
    const { rerender } = render(section({ appliedCodes: [...stale] }))

    await user.click(
      screen.getByRole('button', {
        name: 'cart.promoCode.removeAriaLabel:OVER100',
      })
    )
    rerender(section())

    await waitFor(() =>
      expect(
        screen.getByRole('textbox', { name: 'cart.promoCode.label' })
      ).toHaveFocus()
    )
  })

  it.each([
    'inactive',
    'outOfPeriod',
    'notApplicable',
    'usedUp',
    'notCombinable',
  ] as const)(
    'says why a code with reason %s no longer applies, never that it is applied',
    (reason) => {
      render(
        section({
          appliedCodes: [{ id: 'dc-1', code: 'OLD', applied: false, reason }],
        })
      )

      expect(
        screen.getByText(
          `cart.promoCode.errors.${reason} cart.promoCode.notApplied:OLD`
        )
      ).toBeInTheDocument()
      expect(screen.queryByText(/promoCode\.applied/)).not.toBeInTheDocument()
    }
  )

  it('prefers a working code over one that no longer applies', () => {
    render(
      section({
        appliedCodes: [
          { id: 'dc-1', code: 'STALE', applied: false },
          { id: 'dc-2', code: 'SAVE10', applied: true },
        ],
      })
    )

    expect(
      screen.getByText('cart.promoCode.applied:SAVE10')
    ).toBeInTheDocument()
  })

  it('moves focus to the applied code after a code is applied, keeping the status region', async () => {
    const user = userEvent.setup()
    const { rerender } = render(section())
    await openSection(user)
    const status = sectionContent().getByRole('status')

    await user.type(
      screen.getByRole('textbox', { name: 'cart.promoCode.label' }),
      'SAVE10{Enter}'
    )
    rerender(
      section({ appliedCodes: [{ id: 'dc-1', code: 'SAVE10', applied: true }] })
    )

    await waitFor(() =>
      expect(screen.getByText('cart.promoCode.applied:SAVE10')).toHaveFocus()
    )
    expect(sectionContent().getByRole('status')).toBe(status)
  })

  it('keeps focus in the field after a rejected code', async () => {
    mockApplyCode.mockResolvedValue({ success: false, error: new Error() })
    const user = userEvent.setup()
    const { rerender } = render(section())
    await openSection(user)
    const input = screen.getByRole('textbox', { name: 'cart.promoCode.label' })

    await user.type(input, 'NOPE{Enter}')
    expect(input).toHaveFocus()

    rerender(
      section({ appliedCodes: [{ id: 'dc-1', code: 'OTHER', applied: true }] })
    )
    expect(screen.getByText('cart.promoCode.applied:OTHER')).not.toHaveFocus()
  })

  it('moves focus to the input after the code is removed', async () => {
    const user = userEvent.setup()
    const { rerender } = render(
      section({ appliedCodes: [{ id: 'dc-1', code: 'SAVE10', applied: true }] })
    )

    await user.click(
      screen.getByRole('button', {
        name: 'cart.promoCode.removeAriaLabel:SAVE10',
      })
    )
    rerender(section())

    await waitFor(() =>
      expect(
        screen.getByRole('textbox', { name: 'cart.promoCode.label' })
      ).toHaveFocus()
    )
  })

  it('leaves focus where the shopper moved it while the code was being applied', async () => {
    let resolveApply: (value: {
      success: true
      data: object
    }) => void = () => {}
    mockApplyCode.mockReturnValue(
      new Promise((resolve) => {
        resolveApply = resolve
      })
    )
    const user = userEvent.setup()
    const { rerender } = render(
      <>
        {section()}
        <button type='button'>Checkout</button>
      </>
    )
    await openSection(user)

    await user.type(
      screen.getByRole('textbox', { name: 'cart.promoCode.label' }),
      'SAVE10{Enter}'
    )
    await user.tab()
    await user.tab()
    const checkout = screen.getByRole('button', { name: 'Checkout' })
    expect(checkout).toHaveFocus()

    resolveApply({ success: true, data: {} })
    rerender(
      <>
        {section({
          appliedCodes: [{ id: 'dc-1', code: 'SAVE10', applied: true }],
        })}
        <button type='button'>Checkout</button>
      </>
    )

    await waitFor(() =>
      expect(screen.getByText('cart.promoCode.applied:SAVE10')).toBeVisible()
    )
    expect(checkout).toHaveFocus()
  })

  it('leaves focus where the shopper moved it while the code was being removed', async () => {
    const user = userEvent.setup()
    const { rerender } = render(
      <>
        {section({
          appliedCodes: [{ id: 'dc-1', code: 'SAVE10', applied: true }],
        })}
        <button type='button'>Checkout</button>
      </>
    )

    await user.click(
      screen.getByRole('button', {
        name: 'cart.promoCode.removeAriaLabel:SAVE10',
      })
    )
    await user.tab()
    const checkout = screen.getByRole('button', { name: 'Checkout' })
    expect(checkout).toHaveFocus()

    rerender(
      <>
        {section()}
        <button type='button'>Checkout</button>
      </>
    )

    expect(
      screen.getByRole('textbox', { name: 'cart.promoCode.label' })
    ).not.toHaveFocus()
    expect(checkout).toHaveFocus()
  })
})
