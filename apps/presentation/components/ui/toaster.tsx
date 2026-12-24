'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
} from 'react'
import { useTranslations } from 'next-intl'
import { Toaster as Sonner, toast as sonnerToast } from 'sonner'
import { MAIN_CONTENT_ID } from '@/components/layout/page-shell'
import { focusFellToPage } from '@/lib/focus'

const MESSAGE = '[data-sonner-toast]'
// sonner lists the newest message first
const NEWEST_MESSAGE = `${MESSAGE}:not([data-removed="true"])`
// sonner's own shortcut focuses its list, which shows no focus, and leaves Alt+T to the browser as well
const NO_SONNER_HOTKEY: string[] = []
const TABBABLE =
  'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
const VISIBLE_MESSAGES = 3
// Long enough for a screen reader to read it out; the text then leaves the live region
const ANNOUNCEMENT_MS = 7000

interface Announcement {
  key: number
  text: string
  assertive: boolean
}

interface ToasterContextValue {
  /** Pointer over the messages, focus in them, a modal layer open or the page hidden: no message closes meanwhile. */
  paused: boolean
  shortcut: string
  usesKeyboard: () => boolean
  /** A modal layer keeps focus: the shortcut can't reach the messages meanwhile. */
  modalOpen: boolean
  announce: (text: string, assertive: boolean) => () => void
  returnFocus: () => void
  messageLeft: () => void
}

const ToasterContext = createContext<ToasterContextValue | null>(null)

const subscribeNever = () => () => {}
const shortcutLabel = () =>
  /Mac|iPhone|iPad/.test(navigator.userAgent) ? 'Option+T' : 'Alt+T'

const subscribeToVisibility = (onChange: () => void) => {
  document.addEventListener('visibilitychange', onChange)
  return () => document.removeEventListener('visibilitychange', onChange)
}

// Radix's modal layers (dialogs, sheets, menus) shut the pointer out of the page while they keep focus in
const modalLayerOpen = () => document.body.style.pointerEvents === 'none'
const subscribeToModalLayers = (onChange: () => void) => {
  const observer = new MutationObserver(onChange)
  observer.observe(document.body, {
    attributes: true,
    attributeFilter: ['style'],
  })
  return () => observer.disconnect()
}

// A phone's on-screen keyboard types into fields only: a key there other than Tab says nothing about a keyboard
const isKeyboardUse = (event: KeyboardEvent) =>
  event.key === 'Tab' ||
  !(
    event.target instanceof HTMLElement &&
    (event.target.isContentEditable ||
      event.target.matches('input, textarea, select'))
  )

const isShortcut = (event: KeyboardEvent) =>
  event.altKey &&
  !event.ctrlKey &&
  !event.metaKey &&
  !event.shiftKey &&
  event.code === 'KeyT'

// sonner's own live region would read each message whole, its close button included
const muteSonnerLiveRegion = (section: HTMLElement | null) => {
  section?.setAttribute('aria-live', 'off')
}

// sonner sends focus back on any way out of the messages, a click elsewhere included: the Toaster does it on Tab
const keepFromSonner = (event: SyntheticEvent) => event.stopPropagation()

/** The global messages: text announced once, reached with Alt+T (Option+T), kept while pointed at or focused. */
export function Toaster() {
  const t = useTranslations('common.messages')
  const shortcut = useSyncExternalStore(
    subscribeNever,
    shortcutLabel,
    () => 'Alt+T'
  )
  const pageHidden = useSyncExternalStore(
    subscribeToVisibility,
    () => document.hidden,
    () => false
  )
  const modalOpen = useSyncExternalStore(
    subscribeToModalLayers,
    modalLayerOpen,
    () => false
  )
  const messagesRef = useRef<HTMLDivElement>(null)
  const returnTarget = useRef<HTMLElement | null>(null)
  const focusWasInMessages = useRef(false)
  const announcementKey = useRef(0)
  const usedKeyboard = useRef(false)
  const [pointerInside, setPointerInside] = useState(false)
  const [focusInside, setFocusInside] = useState(false)
  const [announcements, setAnnouncements] = useState<Announcement[]>([])

  const returnFocus = useCallback(() => {
    const target = returnTarget.current
    target?.focus({ preventScroll: true })
    if (!target?.isConnected || document.activeElement !== target) {
      document.getElementById(MAIN_CONTENT_ID)?.focus({ preventScroll: true })
    }
  }, [])

  // Pointer and focus are read on the document: the message they were on may leave without an event
  useEffect(() => {
    const inMessages = (node: EventTarget | null) =>
      node instanceof Node && Boolean(messagesRef.current?.contains(node))
    // Tab past the first or last message goes back to where the shopper was, as sonner did
    const tabBack = (event: KeyboardEvent) => {
      const tabbable = [
        ...(messagesRef.current?.querySelectorAll<HTMLElement>(TABBABLE) ?? []),
      ]
      const edge = event.shiftKey ? tabbable[0] : tabbable.at(-1)
      const target = returnTarget.current
      if (edge && document.activeElement === edge && target?.isConnected) {
        event.preventDefault()
        target.focus({ preventScroll: true })
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (isKeyboardUse(event)) {
        usedKeyboard.current = true
      }
      if (event.key === 'Tab') {
        tabBack(event)
        return
      }
      if (!isShortcut(event) || modalLayerOpen()) {
        return
      }
      const newest =
        messagesRef.current?.querySelector<HTMLElement>(NEWEST_MESSAGE)
      if (newest) {
        event.preventDefault()
        newest.focus()
      }
    }
    const onPointerDown = () => {
      usedKeyboard.current = false
    }
    const onPointerOver = (event: PointerEvent) =>
      setPointerInside(inMessages(event.target))
    const onPointerOut = (event: PointerEvent) => {
      if (!event.relatedTarget) {
        setPointerInside(false)
      }
    }
    const onFocusIn = (event: FocusEvent) => {
      const inside = inMessages(event.target)
      if (inside && !inMessages(event.relatedTarget)) {
        returnTarget.current =
          event.relatedTarget instanceof HTMLElement
            ? event.relatedTarget
            : null
      }
      focusWasInMessages.current = inside
      setFocusInside(inside)
    }
    // Focus moving to nothing: a message removed under it, or another window
    const onFocusOut = (event: FocusEvent) => {
      if (!event.relatedTarget && inMessages(event.target)) {
        setFocusInside(false)
      }
    }
    const listeners = [
      ['keydown', onKeyDown],
      ['pointerdown', onPointerDown],
      ['pointerover', onPointerOver],
      ['pointerout', onPointerOut],
      ['focusin', onFocusIn],
      ['focusout', onFocusOut],
    ] as const
    for (const [type, listener] of listeners) {
      document.addEventListener(type, listener as EventListener, true)
    }
    return () => {
      for (const [type, listener] of listeners) {
        document.removeEventListener(type, listener as EventListener, true)
      }
    }
  }, [])

  const messageLeft = useCallback(() => {
    if (focusWasInMessages.current && focusFellToPage()) {
      returnFocus()
    }
    const inside = Boolean(
      messagesRef.current?.contains(document.activeElement)
    )
    focusWasInMessages.current = inside
    setFocusInside(inside)
    setPointerInside(false)
  }, [returnFocus])

  const announce = useCallback((text: string, assertive: boolean) => {
    const key = ++announcementKey.current
    const remove = () =>
      setAnnouncements((list) => list.filter((entry) => entry.key !== key))
    setAnnouncements((list) => [...list, { key, text, assertive }])
    const timeout = setTimeout(remove, ANNOUNCEMENT_MS)
    return () => {
      clearTimeout(timeout)
      remove()
    }
  }, [])

  const value = useMemo(
    () => ({
      paused: pointerInside || focusInside || modalOpen || pageHidden,
      shortcut,
      usesKeyboard: () => usedKeyboard.current,
      modalOpen,
      announce,
      returnFocus,
      messageLeft,
    }),
    [
      pointerInside,
      focusInside,
      modalOpen,
      pageHidden,
      shortcut,
      announce,
      returnFocus,
      messageLeft,
    ]
  )

  const announced = (assertive: boolean) =>
    announcements
      .filter((entry) => entry.assertive === assertive)
      .map((entry) => <p key={entry.key}>{entry.text}</p>)

  return (
    <ToasterContext value={value}>
      <div
        ref={messagesRef}
        onFocusCapture={keepFromSonner}
        onBlurCapture={keepFromSonner}
      >
        <Sonner
          ref={muteSonnerLiveRegion}
          position='bottom-right'
          hotkey={NO_SONNER_HOTKEY}
          // Spread out and all shown while focused, so no focused message sits behind another or out of sight
          expand={focusInside}
          visibleToasts={focusInside ? Infinity : VISIBLE_MESSAGES}
          customAriaLabel={t('region', { shortcut })}
        />
      </div>
      {/* Not atomic: each new message is read out alone, not with the ones before it */}
      <div
        role='status'
        aria-live='polite'
        aria-atomic='false'
        aria-relevant='additions text'
        className='sr-only'
      >
        {announced(false)}
      </div>
      <div
        role='alert'
        aria-live='assertive'
        aria-atomic='false'
        aria-relevant='additions text'
        className='sr-only'
      >
        {announced(true)}
      </div>
    </ToasterContext>
  )
}

/** What the Toaster adds to a Toast it shows; null for a Toast on the page, which is its own live region. */
export function useToasterMessage({
  id,
  duration = Infinity,
  assertive,
  onAutoClose,
  rootRef,
  textRef,
  content,
}: {
  id?: string | number
  duration?: number
  assertive: boolean
  onAutoClose?: () => void
  rootRef: RefObject<HTMLElement | null>
  textRef: RefObject<HTMLElement | null>
  content: ReactNode
}) {
  const toaster = useContext(ToasterContext)
  const remaining = useRef(duration)
  // Decided when the message shows: sonner measures it then, so its height may not change later
  const [namesShortcut] = useState(() => toaster?.usesKeyboard() ?? false)
  const inToaster = toaster !== null && id !== undefined
  const paused = toaster?.paused ?? true
  const announce = toaster?.announce
  const messageLeft = toaster?.messageLeft

  const expire = useEffectEvent(() => {
    onAutoClose?.()
    sonnerToast.dismiss(id)
  })

  useEffect(() => {
    if (!inToaster || paused || remaining.current === Infinity) {
      return
    }
    const startedAt = Date.now()
    const timeout = setTimeout(() => expire(), remaining.current)
    return () => {
      clearTimeout(timeout)
      remaining.current -= Date.now() - startedAt
    }
  }, [inToaster, paused])

  useEffect(() => {
    if (!announce || id === undefined) {
      return
    }
    return announce(textRef.current?.textContent ?? '', assertive)
  }, [announce, id, assertive, textRef, content])

  // A message may leave without a pointer or focus event: the Toaster looks again
  useEffect(() => () => messageLeft?.(), [messageLeft])

  if (!inToaster) {
    return null
  }

  return {
    shortcutHint: namesShortcut ? toaster.shortcut : null,
    // Kept in place, so the message keeps its height
    shortcutHidden: toaster.modalOpen,
    close: () => {
      // Safari focuses the list item, not the button, on a click
      if (rootRef.current?.closest(MESSAGE)?.contains(document.activeElement)) {
        toaster.returnFocus()
      }
      sonnerToast.dismiss(id)
    },
  }
}
