import { act, screen } from '@testing-library/react'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { CartPreview } from '@/features/cart/cart-preview'
import { cartWithTwoLines } from '@/test-utils/cart'
import { stubObservers } from '@/test-utils/observers'

// The media query is under test here: a line is only its name
jest.mock('@/features/cart/components/cart-item/cart-item-compact', () => ({
  CartItemCompact: ({ item }: { item: { name: string } }) => <p>{item.name}</p>,
}))
jest.mock('@/features/cart/components/cart-summary', () => ({
  CartSummary: () => null,
}))

function stubMatchMedia(matches: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({
      matches,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }),
  })
}

let container: HTMLElement
let root: Root | undefined

/** Renders the checkout summary as a server does, where no query matches, and hydrates it in a wide window. */
async function reloadSummary(lineCount: number) {
  const mug = cartWithTwoLines.lineItems[1]
  const lineItems = Array.from({ length: lineCount }, (_, index) => ({
    ...mug,
    id: `line-${index}`,
  }))
  const summary = (
    <CartPreview
      cart={{ ...cartWithTwoLines, lineItems }}
      scrollable
    />
  )
  const onRecoverableError = jest.fn()

  stubMatchMedia(false)
  container.innerHTML = renderToString(summary)
  stubMatchMedia(true)
  await act(async () => {
    root = hydrateRoot(container, summary, { onRecoverableError })
  })
  return { onRecoverableError }
}

beforeAll(stubObservers)
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
})
afterEach(() => {
  act(() => root?.unmount())
  container.remove()
})

describe('useMediaQuery when the page is hydrated', () => {
  it('gives the list box of a short summary its region and tab stop', async () => {
    await reloadSummary(2)

    expect(
      screen.getByRole('region', { name: 'common.products' })
    ).toHaveAttribute('tabindex', '0')
  })

  it('collapses a long summary without React rebuilding the page', async () => {
    const { onRecoverableError } = await reloadSummary(4)

    expect(screen.getAllByText('Mug')).toHaveLength(2)
    expect(onRecoverableError).not.toHaveBeenCalled()
  })
})
