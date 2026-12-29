jest.unmock('next-intl')

import { useState } from 'react'
import { act, fireEvent, screen, within } from '@testing-library/react'
import { expectNoAxeViolations } from '@/test-utils/axe'
import { renderInLocale, type TestLocale } from '@/test-utils/intl'
import { MAIN_CONTENT_ID } from '@/components/layout/page-shell'
import { Dialog, DialogContent, DialogTitle } from '../dialog'
import { addToast, dismissAllToasts, dismissToastById } from '../toast'
import { Toaster } from '../toaster'

const TEXT = 'Added to wishlist'

/** A page with the shopper's control, one to take it off the page, the main content and the Toaster. */
function Page() {
  const [hasTrigger, setHasTrigger] = useState(true)
  return (
    <>
      {hasTrigger && <button type='button'>Save</button>}
      <input aria-label='E-mail' />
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

/** The page with a modal dialog open over it, as an address sheet is. */
const renderPageWithDialog = () =>
  renderInLocale(
    <>
      <Page />
      <Dialog defaultOpen>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Edit address</DialogTitle>
        </DialogContent>
      </Dialog>
    </>,
    'en'
  )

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

/** Lets the Toaster see a modal layer open or close: it watches the body's style. */
const seeModalLayers = () => act(async () => {})

/** A shown message: sonner's list item, the element that takes focus; not one sonner is taking away. */
const messageItem = (text = TEXT) =>
  within(screen.getByRole('region'))
    .queryAllByRole('listitem')
    .find(
      (item) =>
        item.dataset.removed !== 'true' && item.textContent?.includes(text)
    )

const closeButton = (text = TEXT) =>
  within(messageItem(text)!).getByRole('button', { name: 'Close' })

const shortcutLine = (text = TEXT) =>
  within(messageItem(text)!).queryByText(/(Alt|Option)\+T/)

const trigger = () => screen.getByRole('button', { name: 'Save' })

const focus = (element: HTMLElement) => act(() => element.focus())

const useKeyboard = () =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab' })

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
  describe('announcing', () => {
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

    it('reads a second message out alone, not with the first', () => {
      renderPage()

      show({ children: TEXT })
      show({ children: 'Removed from wishlist' })

      const status = screen.getByRole('status')
      expect(status).toHaveAttribute('aria-atomic', 'false')
      expect(status).toHaveAttribute('aria-relevant', 'additions text')
      expect([...status.children].map((entry) => entry.textContent)).toEqual([
        TEXT,
        'Removed from wishlist',
      ])
    })

    it('keeps the close button out of every live region and names it', () => {
      renderPage()

      show({ type: 'success', children: TEXT })

      expect(
        closeButton().closest('[aria-live]:not([aria-live="off"])')
      ).toBeNull()
    })

    it('announces an error assertively', () => {
      renderPage()

      show({ type: 'error', children: 'Failed to save' })

      const alert = screen.getByRole('alert')
      expect(alert.textContent).toBe('Failed to save')
      expect(alert).toHaveAttribute('aria-atomic', 'false')
      expect(screen.getByRole('status')).toBeEmptyDOMElement()
    })

    it('announces a message, and keeps it readable, while a dialog hides the rest of the page', async () => {
      renderPageWithDialog()
      await seeModalLayers()

      show({ type: 'error', children: 'Failed to save' })

      expect(screen.getByRole('alert').textContent).toBe('Failed to save')
      expect(
        within(screen.getByRole('region')).getByText('Failed to save')
      ).toBeInTheDocument()
    })

    it('takes the text out of the live region after a while, the message staying', () => {
      renderPage()
      show({ children: TEXT, duration: Infinity })

      advance(7000)

      expect(screen.getByRole('status')).toBeEmptyDOMElement()
      expect(messageItem()).toBeDefined()
    })

    it('announces a message shown again under its id, with its new text', () => {
      renderPage()
      show({ id: 'saving', children: 'Saving' })
      const first = screen.getByRole('status').firstElementChild

      show({ id: 'saving', children: 'Saved' })

      const status = screen.getByRole('status')
      expect(status.textContent).toBe('Saved')
      expect(status.firstElementChild).not.toBe(first)
    })
  })

  describe('timing', () => {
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

    it('keeps a message while the page is hidden', () => {
      renderPage()
      show({ children: TEXT, duration: 7000 })
      const hidden = jest.spyOn(document, 'hidden', 'get')

      hidden.mockReturnValue(true)
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'))
      })
      advance(60_000)
      expect(messageItem()).toBeDefined()

      hidden.mockReturnValue(false)
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'))
      })
      advance(7000)
      settle()
      expect(messageItem()).toBeUndefined()
    })

    it('closes the next message on time after one is closed with the pointer over it', () => {
      renderPage()
      show({ children: TEXT })
      fireEvent.pointerEnter(messageItem()!)
      fireEvent.click(closeButton())
      settle()

      show({ children: 'Removed from wishlist', duration: 7000 })
      advance(7000)
      settle()

      expect(messageItem('Removed from wishlist')).toBeUndefined()
    })

    it('closes the next message on time after a focused one leaves without a blur', () => {
      renderPage()
      show({ id: 'saved', children: TEXT })
      pressShortcut()

      act(() => {
        dismissToastById('saved')
      })
      settle()
      show({ children: 'Removed from wishlist', duration: 7000 })
      advance(7000)
      settle()

      expect(messageItem('Removed from wishlist')).toBeUndefined()
    })

    it('starts the time of a message shown again under its id over', () => {
      renderPage()
      show({ id: 'saved', children: TEXT, duration: 7000 })
      advance(6000)

      show({ id: 'saved', children: TEXT, duration: 7000 })
      advance(6999)
      expect(messageItem()).toBeDefined()

      advance(1)
      settle()
      expect(messageItem()).toBeUndefined()
    })

    it('closes a message shown without a time limit once it is shown again with one', () => {
      renderPage()
      show({ id: 'reorder', children: 'Working', duration: Infinity })
      advance(60_000)

      show({ id: 'reorder', children: 'Done', duration: 7000 })
      advance(7000)
      settle()

      expect(messageItem('Done')).toBeUndefined()
    })
  })

  describe('a modal layer open', () => {
    it('keeps every message and offers no shortcut while a modal dialog keeps focus, and gives both back once it closes', async () => {
      renderPageWithDialog()
      await seeModalLayers()
      useKeyboard()

      show({ children: TEXT, duration: 7000 })
      advance(60_000)
      expect(messageItem()).toBeDefined()
      // Hidden in place: the message keeps its height
      expect(shortcutLine()).toHaveClass('invisible')
      expect(pressShortcut()).toBe(true)
      expect(messageItem()).not.toHaveFocus()

      fireEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', {
          name: 'Close',
        })
      )
      await seeModalLayers()

      expect(shortcutLine()).not.toHaveClass('invisible')
      advance(6999)
      expect(messageItem()).toBeDefined()
      advance(1)
      settle()
      expect(messageItem()).toBeUndefined()
    })
  })

  describe('keyboard', () => {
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

    it('shows a fourth message, and every other, while focus is in the messages', () => {
      renderPage()
      for (const text of ['First', 'Second', 'Third', 'Fourth']) {
        show({ children: text })
      }
      expect(messageItem('First')).toHaveAttribute('data-visible', 'false')

      pressShortcut()

      for (const text of ['First', 'Second', 'Third', 'Fourth']) {
        expect(messageItem(text)).toHaveAttribute('data-visible', 'true')
      }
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

    it('hands focus back when a click on the close button leaves focus on the message, as in Safari, and closes the next message on time', () => {
      renderPage()
      focus(trigger())
      show({ children: TEXT })
      show({ children: 'Removed from wishlist' })
      focus(messageItem()!)

      fireEvent.click(closeButton())

      expect(trigger()).toHaveFocus()
      settle()
      show({ children: 'Saved again', duration: 7000 })
      advance(7000)
      settle()
      expect(messageItem('Saved again')).toBeUndefined()
    })

    it('hands focus back when a focused message is closed for it', () => {
      renderPage()
      focus(trigger())
      show({ id: 'saved', children: TEXT })
      pressShortcut()

      act(() => {
        dismissToastById('saved')
      })
      settle()

      expect(trigger()).toHaveFocus()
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

    it('sends focus back to where the shopper was when Tab or Shift+Tab leaves the messages', () => {
      renderPage()
      focus(trigger())
      show({ children: TEXT })
      pressShortcut()
      focus(closeButton())

      expect(fireEvent.keyDown(closeButton(), { key: 'Tab' })).toBe(false)
      expect(trigger()).toHaveFocus()

      pressShortcut()
      expect(
        fireEvent.keyDown(messageItem()!, { key: 'Tab', shiftKey: true })
      ).toBe(false)
      expect(trigger()).toHaveFocus()
    })

    it('leaves Tab inside the messages to the browser', () => {
      renderPage()
      focus(trigger())
      show({ children: TEXT })
      pressShortcut()

      expect(fireEvent.keyDown(messageItem()!, { key: 'Tab' })).toBe(true)
      expect(messageItem()).toHaveFocus()
    })

    it('lets the messages time out again once focus leaves them for the page itself', () => {
      renderPage()
      show({ children: TEXT, duration: 7000 })
      pressShortcut()

      // A click on plain text: focus goes to no element, and no focusin follows
      act(() => messageItem()!.blur())
      advance(7000)
      settle()

      expect(messageItem()).toBeUndefined()
    })

    it('leaves focus where the shopper clicks after a message had it', () => {
      renderPage()
      focus(trigger())
      show({ children: TEXT })
      pressShortcut()
      const leave = screen.getByRole('button', { name: 'Leave' })
      // jsdom keeps the clicked button focused even when focus is sent back on the way: the attempt shows here
      const sentBack = jest.fn()
      trigger().addEventListener('focus', sentBack)

      fireEvent.pointerDown(leave)
      focus(leave)

      expect(leave).toHaveFocus()
      expect(sentBack).not.toHaveBeenCalled()
    })
  })

  describe('the shortcut line', () => {
    it.each([
      ['en', 'Press Alt+T to go to messages'],
      ['de', 'Mit Alt+T gelangen Sie zu den Meldungen'],
    ] as const)(
      'shows a keyboard user the shortcut in %s, hidden from screen readers that hear it in the name of the messages',
      (locale, hint) => {
        renderPage(locale)
        useKeyboard()

        show({ children: TEXT })

        expect(within(messageItem()!).getByText(hint)).toHaveAttribute(
          'aria-hidden',
          'true'
        )
      }
    )

    it('shows no shortcut before the shopper uses the keyboard', () => {
      renderPage()

      show({ children: TEXT })

      expect(shortcutLine()).not.toBeInTheDocument()
    })

    it('shows no shortcut after keys typed into a field, as a phone keyboard sends them', () => {
      renderPage()
      const field = screen.getByRole('textbox', { name: 'E-mail' })
      fireEvent.pointerDown(field)
      fireEvent.keyDown(field, { key: 'a' })

      fireEvent.keyDown(field, { key: 'Enter' })
      show({ children: TEXT })

      expect(shortcutLine()).not.toBeInTheDocument()
    })

    it('names the shortcut after Tab in a field', () => {
      renderPage()
      const field = screen.getByRole('textbox', { name: 'E-mail' })
      fireEvent.pointerDown(field)

      fireEvent.keyDown(field, { key: 'Tab' })
      show({ children: TEXT })

      expect(shortcutLine()).toBeInTheDocument()
    })

    it('shows no shortcut after a pointer press', () => {
      renderPage()
      useKeyboard()
      fireEvent.pointerDown(trigger())

      show({ children: TEXT })

      expect(shortcutLine()).not.toBeInTheDocument()
    })

    it('names the shortcut in a message shown after a pointer press, then a key press', () => {
      renderPage()
      fireEvent.pointerDown(trigger())
      useKeyboard()

      show({ children: TEXT })

      expect(shortcutLine()).toBeInTheDocument()
    })

    it('names the shortcut Option+T on Apple keyboards', () => {
      jest
        .spyOn(navigator, 'userAgent', 'get')
        .mockReturnValue('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')
      renderPage()
      useKeyboard()

      show({ children: TEXT })

      expect(
        screen.getByRole('region', { name: 'Messages (Option+T)' })
      ).toBeInTheDocument()
      expect(
        within(messageItem()!).getByText('Press Option+T to go to messages')
      ).toBeInTheDocument()
    })
  })

  it('breaks no rule with a message shown', async () => {
    const { container } = renderPage()
    show({ type: 'error', children: TEXT })

    jest.useRealTimers()
    await expectNoAxeViolations(container)
    jest.useFakeTimers()
  })
})
