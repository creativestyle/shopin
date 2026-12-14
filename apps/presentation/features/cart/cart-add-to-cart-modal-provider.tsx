'use client'

import * as React from 'react'
import { createContext, useContext, useRef, useState } from 'react'
import { AddToCartModal } from './components/add-to-cart-modal'

/** Replaces the sheet's added-to-cart confirmation for one opening. */
export interface AddToCartModalNotice {
  message: string
  notAdded?: { message: string; lines: string[] }
}

interface AddToCartModalContextType {
  open: boolean
  setOpen: (open: boolean, notice?: AddToCartModalNotice) => void
  setTrigger: (element: HTMLElement | null) => void
}

const AddToCartModalContext = createContext<
  AddToCartModalContextType | undefined
>(undefined)

export function AddToCartModalProvider({
  children,
}: {
  children: React.ReactNode
}) {
  const [open, setOpenState] = useState(false)
  const [notice, setNotice] = useState<AddToCartModalNotice | null>(null)
  const triggerRef = useRef<HTMLElement | null>(null)

  const setTrigger = (element: HTMLElement | null) => {
    triggerRef.current = element
  }

  const setOpen = (next: boolean, nextNotice?: AddToCartModalNotice) => {
    if (next) {
      setNotice(nextNotice ?? null)
    }
    setOpenState(next)
  }

  return (
    <AddToCartModalContext.Provider value={{ open, setOpen, setTrigger }}>
      {children}
      <AddToCartModal
        open={open}
        onOpenChange={setOpen}
        restoreFocusRef={triggerRef}
        notice={notice}
        // Kept through the slide-out so the text does not jump
        onClosed={() => setNotice(null)}
      />
    </AddToCartModalContext.Provider>
  )
}

export function useAddToCartModal() {
  const context = useContext(AddToCartModalContext)
  if (context === undefined) {
    throw new Error(
      'useAddToCartModal must be used within an AddToCartModalProvider'
    )
  }
  return context
}
