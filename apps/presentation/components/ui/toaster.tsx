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
} from 'react'
import { useTranslations } from 'next-intl'
import { Toaster as Sonner, toast as sonnerToast } from 'sonner'
import { MAIN_CONTENT_ID } from '@/components/layout/page-shell'

// sonner lists the newest message first
const NEWEST_MESSAGE = '[data-sonner-toast]:not([data-removed="true"])'
// sonner's own shortcut focuses its list, which shows no focus, and leaves Alt+T to the browser as well
const NO_SONNER_HOTKEY: string[] = []

interface Announcement {
  id: string | number
  text: string
  assertive: boolean
}

interface ToasterContextValue {
  /** Pointer over the messages, focus in them or the page hidden: no message closes meanwhile. */
  paused: boolean
  shortcut: string
  usesKeyboard: () => boolean
  announce: (
    id: string | number,
    text: string,
    assertive: boolean
  ) => () => void
  returnFocus: () => void
}

const ToasterContext = createContext<ToasterContextValue | null>(null)

const subscribeNever = () => () => {}
const shortcutLabel = () =>
  /Mac|iPhone|iPad/.test(navigator.userAgent) ? 'Option+T' : 'Alt+T'

const subscribeToVisibility = (onChange: () => void) => {
  document.addEventListener('visibilitychange', onChange)
  return () => document.removeEventListener('visibilitychange', onChange)
}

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
  const messagesRef = useRef<HTMLDivElement>(null)
  const returnTarget = useRef<HTMLElement | null>(null)
  const usedKeyboard = useRef(true)
  const [pointerInside, setPointerInside] = useState(false)
  const [focusInside, setFocusInside] = useState(false)
  const [announcements, setAnnouncements] = useState<Announcement[]>([])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      usedKeyboard.current = true
      if (!isShortcut(event)) {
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
    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('pointerdown', onPointerDown, true)
    }
  }, [])

  const announce = useCallback(
    (id: string | number, text: string, assertive: boolean) => {
      setAnnouncements((list) => [...list, { id, text, assertive }])
      return () =>
        setAnnouncements((list) => list.filter((entry) => entry.id !== id))
    },
    []
  )

  const returnFocus = useCallback(() => {
    const target = returnTarget.current
    target?.focus({ preventScroll: true })
    if (!target?.isConnected || document.activeElement !== target) {
      document.getElementById(MAIN_CONTENT_ID)?.focus({ preventScroll: true })
    }
  }, [])

  const value = useMemo(
    () => ({
      paused: pointerInside || focusInside || pageHidden,
      shortcut,
      usesKeyboard: () => usedKeyboard.current,
      announce,
      returnFocus,
    }),
    [pointerInside, focusInside, pageHidden, shortcut, announce, returnFocus]
  )

  const announced = (assertive: boolean) =>
    announcements
      .filter((entry) => entry.assertive === assertive)
      .map((entry) => <p key={entry.id}>{entry.text}</p>)

  return (
    <ToasterContext value={value}>
      <div
        ref={messagesRef}
        onFocus={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            returnTarget.current =
              event.relatedTarget instanceof HTMLElement
                ? event.relatedTarget
                : null
          }
          setFocusInside(true)
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setFocusInside(false)
          }
        }}
        onPointerEnter={() => setPointerInside(true)}
        onPointerLeave={() => setPointerInside(false)}
      >
        <Sonner
          ref={muteSonnerLiveRegion}
          position='bottom-right'
          hotkey={NO_SONNER_HOTKEY}
          // Spread out while focused, so no focused message sits behind another
          expand={focusInside}
          customAriaLabel={t('region', { shortcut })}
        />
      </div>
      <div
        role='status'
        aria-live='polite'
        className='sr-only'
      >
        {announced(false)}
      </div>
      <div
        role='alert'
        aria-live='assertive'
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
  const [showHint] = useState(() => toaster?.usesKeyboard() ?? false)
  const inToaster = toaster !== null && id !== undefined
  const paused = toaster?.paused ?? true
  const announce = toaster?.announce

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
    return announce(id, textRef.current?.textContent ?? '', assertive)
  }, [announce, id, assertive, textRef, content])

  if (!inToaster) {
    return null
  }

  return {
    shortcutHint: showHint ? toaster.shortcut : null,
    close: () => {
      if (rootRef.current?.contains(document.activeElement)) {
        toaster.returnFocus()
      }
      sonnerToast.dismiss(id)
    },
  }
}
