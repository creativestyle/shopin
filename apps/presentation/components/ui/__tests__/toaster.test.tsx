jest.unmock('next-intl')

import { useState } from 'react'
import { act, fireEvent, screen, within } from '@testing-library/react'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { renderInLocale, type TestLocale } from '@/test-utils/intl'
import { MAIN_CONTENT_ID } from '@/components/layout/page-shell'
import { Dialog, DialogContent, DialogTitle } from '../dialog'
import { addToast, dismissAllToasts } from '../toast'
import { Toaster } from '../toaster'

const TEXT = 'Added to wishlist'

/** A page with the shopper's control, one to take it off the page, the main content and the Toaster. */
function Page() {
  const [hasTrigger, setHasTrigger] = useState(true)
  return (
    <>
      {hasTrigger && <button type='button'>Save</button>}
      <button
        type='button'
        onClick={() => setHasTrigger(false)}
      >
        Leave
      </button>
      <main
        id={MAIN_CONTENT_ID}
        tabIndex={-1}
      />
      <Toaster />
    </>
  )
}

const renderPage = (locale: TestLocale = 'en') =>
  renderInLocale(<Page />, locale)

/** Shows a message as the storefront does; sonner adds it on a timer. */
function show(options: Parameters<typeof addToast>[0]) {
  act(() => {
    addToast(options)
  })
  act(() => {
    jest.advanceTimersByTime(0)
  })
}

const advance = (ms: number) =>
  act(() => {
    jest.advanceTimersByTime(ms)
  })

/** Lets sonner take a closed message off the page: a frame, then its exit animation. */
const settle = () => {
  advance(100)
  advance(300)
}

/** A shown message: sonner's list item, the element that takes focus. */
const messageItem = (text = TEXT) =>
  within(screen.getByRole('region'))
    .queryAllByRole('listitem')
    .find((item) => item.textContent?.includes(text))

const closeButton = (text = TEXT) =>
  within(messageItem(text)!).getByRole('button', { name: 'Close' })

const trigger = () => screen.getByRole('button', { name: 'Save' })

const focus = (element: HTMLElement) => act(() => element.focus())

const pressShortcut = () =>
  fireEvent.keyDown(document.activeElement ?? document.body, {
    key: 't',
    code: 'KeyT',
    altKey: true,
  })

beforeEach(() => {
  jest.useFakeTimers()
})

afterEach(() => {
  // sonner keeps its messages in a module: none may reach the next test
  act(() => {
    dismissAllToasts()
    jest.runOnlyPendingTimers()
  })
  jest.useRealTimers()
  jest.restoreAllMocks()
})

describe('Toaster', () => {
  it.each([
    ['en', 'Messages (Alt+T)'],
    ['de', 'Meldungen (Alt+T)'],
  ] as const)(
    'names the messages in %s and leaves announcing them to its own live regions',
    (locale, name) => {
      renderPage(locale)

      expect(screen.getByRole('region', { name })).toHaveAttribute(
        'aria-live',
        'off'
      )
    }
  )

  it('announces a message once, its text only, in a live region mounted before it', () => {
    renderPage()
    const status = screen.getByRole('status')
    expect(status).toBeEmptyDOMElement()

    show({ type: 'success', children: TEXT })

    expect(screen.getByRole('status')).toBe(status)
    expect(status.textContent).toBe(TEXT)
    const announcing = [
      ...document.querySelectorAll('[aria-live]:not([aria-live="off"])'),
    ].filter((element) => element.textContent?.includes(TEXT))
    expect(announcing).toEqual([status])
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
  })

  it('keeps the close button out of every live region and names it', () => {
    renderPage()

    show({ type: 'success', children: TEXT })

    expect(
      closeButton().closest('[aria-live]:not([aria-live="off"])')
    ).toBeNull()
  })

  it('announces a message, and keeps it readable, while a dialog hides the rest of the page', () => {
    renderInLocale(
      <>
        <Page />
        <Dialog open>
          <DialogContent aria-describedby={undefined}>
            <DialogTitle>Edit address</DialogTitle>
          </DialogContent>
        </Dialog>
      </>,
      'en'
    )

    show({ type: 'error', children: 'Failed to save' })

    expect(screen.getByRole('alert').textContent).toBe('Failed to save')
    expect(
      within(screen.getByRole('region')).getByText('Failed to save')
    ).toBeInTheDocument()
  })

  it('announces an error assertively', () => {
    renderPage()

    show({ type: 'error', children: 'Failed to save' })

    expect(screen.getByRole('alert').textContent).toBe('Failed to save')
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('closes a message after its time and takes its text out of the live region', () => {
    renderPage()
    show({ children: TEXT, duration: 7000 })

    advance(6999)
    expect(messageItem()).toBeDefined()

    advance(1)
    settle()
    expect(messageItem()).toBeUndefined()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('keeps a message while focus is in it, and closes it once the rest of its time has passed', () => {
    renderPage()
    show({ children: TEXT, duration: 7000 })
    advance(3000)

    focus(closeButton())
    advance(60_000)
    expect(messageItem()).toBeDefined()

    focus(trigger())
    advance(3999)
    expect(messageItem()).toBeDefined()
    advance(1)
    settle()
    expect(messageItem()).toBeUndefined()
  })

  it('keeps a message while the pointer is over it, and closes it once the rest of its time has passed', () => {
    renderPage()
    show({ children: TEXT, duration: 7000 })
    advance(3000)

    fireEvent.pointerEnter(messageItem()!)
    advance(60_000)
    expect(messageItem()).toBeDefined()

    fireEvent.pointerLeave(messageItem()!)
    advance(3999)
    expect(messageItem()).toBeDefined()
    advance(1)
    settle()
    expect(messageItem()).toBeUndefined()
  })

  it('moves focus to the newest message on Alt+T and spreads the messages out meanwhile', () => {
    renderPage()
    focus(trigger())
    show({ children: 'First' })
    show({ children: 'Second' })
    expect(messageItem('Second')).toHaveAttribute('data-expanded', 'false')

    expect(pressShortcut()).toBe(false)

    expect(messageItem('Second')).toHaveFocus()
    expect(messageItem('Second')).toHaveAttribute('data-expanded', 'true')
    expect(messageItem('First')).toHaveAttribute('data-expanded', 'true')
  })

  it('leaves Alt+T to the page while there is no message', () => {
    renderPage()
    focus(trigger())

    expect(pressShortcut()).toBe(true)
    expect(trigger()).toHaveFocus()
  })

  it('hands focus back to where the shopper was when they close the message', () => {
    renderPage()
    focus(trigger())
    show({ children: TEXT })
    pressShortcut()
    focus(closeButton())

    fireEvent.click(closeButton())

    expect(trigger()).toHaveFocus()
    settle()
    expect(messageItem()).toBeUndefined()
  })

  it('hands focus to the main content when the element the shopper came from is gone', () => {
    renderPage()
    focus(trigger())
    show({ children: TEXT })
    pressShortcut()
    focus(closeButton())
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }))

    fireEvent.click(closeButton())

    expect(document.getElementById(MAIN_CONTENT_ID)).toHaveFocus()
  })

  it.each([
    ['en', 'Press Alt+T to go to messages'],
    ['de', 'Mit Alt+T gelangen Sie zu den Meldungen'],
  ] as const)(
    'shows a keyboard user the shortcut in %s, hidden from screen readers that hear it in the name of the messages',
    (locale, hint) => {
      renderPage(locale)
      fireEvent.keyDown(trigger(), { key: 'Enter' })

      show({ children: TEXT })

      expect(within(messageItem()!).getByText(hint)).toHaveAttribute(
        'aria-hidden',
        'true'
      )
    }
  )

  it('shows no shortcut after a pointer press', () => {
    renderPage()
    fireEvent.pointerDown(trigger())

    show({ children: TEXT })

    expect(within(messageItem()!).queryByText(/Alt\+T/)).not.toBeInTheDocument()
  })

  it('names the shortcut Option+T on Apple keyboards', () => {
    jest
      .spyOn(navigator, 'userAgent', 'get')
      .mockReturnValue('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')
    renderPage()
    fireEvent.keyDown(trigger(), { key: 'Enter' })

    show({ children: TEXT })

    expect(
      screen.getByRole('region', { name: 'Messages (Option+T)' })
    ).toBeInTheDocument()
    expect(
      within(messageItem()!).getByText('Press Option+T to go to messages')
    ).toBeInTheDocument()
  })

  it('breaks no rule with a message shown', async () => {
    const { container } = renderPage()
    show({ type: 'error', children: TEXT })

    jest.useRealTimers()
    await expectNoAxeViolations(container)
    jest.useFakeTimers()
  })
})
