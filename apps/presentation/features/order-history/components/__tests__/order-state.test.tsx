import { render, screen, within } from '@testing-library/react'
import { OrderStateSchema } from '@core/contracts/order/order'
import enUS from '@core/i18n/en-US.json'
import deDE from '@core/i18n/de-DE.json'
import { OrderStateBadge } from '../order-state-badge'
import { OrderStatusProgress } from '../order-status-progress'

// The real messages, not the shared mock's echoed keys: in en-US a state's text equals the state, so de-DE is the
// locale that shows a raw state printed where its translation belongs
let mockMessages: Record<string, unknown> = {}
jest.mock('next-intl', () => ({
  useTranslations:
    (ns: string) =>
    (key: string, values: Record<string, string> = {}) =>
      String(
        `${ns}.${key}`
          .split('.')
          .reduce<unknown>(
            (node, part) => (node as Record<string, unknown>)[part],
            mockMessages
          )
      ).replace(/\{(\w+)\}/g, (_, name: string) => values[name]),
}))

const cases = ['en-US', 'de-DE'].flatMap((locale) =>
  OrderStateSchema.options.map((state) => ({
    locale,
    state,
    messages: (locale === 'de-DE' ? deDE : enUS).orderHistory,
  }))
)

describe.each(cases)('order state $state in $locale', ({ state, messages }) => {
  beforeEach(() => {
    mockMessages = { orderHistory: messages }
  })

  it('the badge shows its translation', () => {
    render(<OrderStateBadge state={state} />)

    expect(screen.getByText(messages.orderState[state])).toBeInTheDocument()
  })

  it('the progress names the state and labels its steps', () => {
    render(<OrderStatusProgress orderState={state} />)

    const steps =
      state === 'Cancelled'
        ? (['Open', 'Cancelled'] as const)
        : (['Open', 'Processing', 'Shipped'] as const)
    const progress = screen.getByRole('progressbar', {
      name: messages.orderStatusAria.replace(
        '{state}',
        messages.orderState[state]
      ),
    })
    expect(
      within(progress)
        .getAllByRole('listitem')
        .map((step) => step.textContent)
    ).toEqual(steps.map((step) => messages.orderState[step]))
  })
})
