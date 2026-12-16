'use client'

import { useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'

// Inputs that bring up no on-screen keyboard
const NO_KEYBOARD_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
])

// Share of the layout height an on-screen keyboard leaves visible, at most
const MAX_VISIBLE_SHARE_WITH_KEYBOARD = 0.75

// Read by scroll-padding-top and sticky offsets
const TOP_BAR_HEIGHT_PROPERTY = '--top-bar-height'

/** Whether focusing this element opens the on-screen keyboard. */
function opensKeyboard(target: EventTarget | null) {
  if (target instanceof HTMLInputElement) {
    return !NO_KEYBOARD_INPUT_TYPES.has(target.type)
  }
  return (
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  )
}

/** Whether an on-screen keyboard covers the bottom of the layout viewport. */
function keyboardIsOpen(viewport: VisualViewport) {
  const layoutHeight = document.documentElement.clientHeight
  return (
    viewport.height * viewport.scale <=
    layoutHeight * MAX_VISIBLE_SHARE_WITH_KEYBOARD
  )
}

interface TopBarFrameProps {
  ariaLabel: string
  className?: string
  children: React.ReactNode
}

export function TopBarFrame({
  ariaLabel,
  className,
  children,
}: TopBarFrameProps) {
  const ref = useRef<HTMLElement>(null)

  // Focus scrolled into view stays clear of the bar (WCAG 2.4.11)
  useEffect(() => {
    const element = ref.current
    if (!element) {
      return
    }
    const root = document.documentElement
    const setHeight = () =>
      root.style.setProperty(
        TOP_BAR_HEIGHT_PROPERTY,
        `${element.offsetHeight}px`
      )

    setHeight()
    const observer = new ResizeObserver(setHeight)
    observer.observe(element, { box: 'border-box' })
    return () => {
      observer.disconnect()
      root.style.removeProperty(TOP_BAR_HEIGHT_PROPERTY)
    }
  }, [])

  useEffect(() => {
    const viewport = window.visualViewport
    const element = ref.current
    if (!viewport || !element) {
      return
    }

    // iOS reports an offset while scrolling too, so follow it only under the keyboard
    const update = () => {
      const offset =
        opensKeyboard(document.activeElement) && keyboardIsOpen(viewport)
          ? Math.max(0, viewport.offsetTop)
          : 0
      element.style.transform = offset > 0 ? `translateY(${offset}px)` : ''
    }
    const reset = () => {
      element.style.transform = ''
    }

    update()
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    document.addEventListener('focusin', update)
    document.addEventListener('focusout', reset)
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
      document.removeEventListener('focusin', update)
      document.removeEventListener('focusout', reset)
      reset()
    }
  }, [])

  return (
    <aside
      ref={ref}
      aria-label={ariaLabel}
      tabIndex={0}
      className={cn(
        'container-type-inline-size sticky top-0 z-50 w-full bg-gray-950 py-1.5',
        'outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-inset',
        className
      )}
    >
      {children}
    </aside>
  )
}
