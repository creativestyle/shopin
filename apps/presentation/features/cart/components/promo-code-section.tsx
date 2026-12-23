'use client'

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useTranslations } from 'next-intl'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { TextInput } from '@/components/ui/inputs/text-input'
import { focusFellToPage } from '@/lib/focus'
import { usePromoCode } from '../hooks/use-promo-code'
import type {
  CartResponse,
  DiscountCodeResponse,
} from '@core/contracts/cart/cart'
import type { OrderResponse } from '@core/contracts/order/order'

// Kept as long as an info toast, time enough to be spoken
const STALE_ANNOUNCEMENT_MS = 7000

interface PromoCodeSectionProps {
  label: string
  appliedCodes?: DiscountCodeResponse[]
  cart: CartResponse | OrderResponse
}

export function PromoCodeSection({
  label,
  appliedCodes,
  cart,
}: PromoCodeSectionProps) {
  const t = useTranslations('cart.promoCode')
  const inputId = useId()
  const errorId = `${inputId}-error`
  const [code, setCode] = useState('')
  const focusInputAfterRemove = useRef(false)
  const focusCodeAfterApply = useRef(false)
  const appliedCodeRef = useRef<HTMLSpanElement>(null)
  const {
    applyCode,
    removeCode,
    isApplying,
    isRemoving,
    feedback,
    clearFeedback,
  } = usePromoCode()

  // Only for the cart it describes: same id and version, or without versions the same cart object
  const describesCart =
    feedback?.type === 'success' &&
    (feedback.cart?.version !== undefined && cart.version !== undefined
      ? feedback.cart.id === cart.id && feedback.cart.version === cart.version
      : feedback.cart === cart)
  const successMessage = describesCart ? feedback.message : ''

  // Prefer a working code; otherwise surface a stale one so it can be removed.
  const appliedCode =
    appliedCodes?.find((entry) => entry.applied) ?? appliedCodes?.[0]
  const stale = appliedCode?.applied === false
  const staleMessage = stale
    ? [
        appliedCode.reason && t(`errors.${appliedCode.reason}`),
        t('notApplied', { code: appliedCode.code }),
      ]
        .filter(Boolean)
        .join(' ')
    : ''

  // Open by default so an active code stays visible; reopen when the code stops applying, so the reason and Remove
  // show even after a collapse.
  const [open, setOpen] = useState(appliedCode ? 'promo-code' : '')
  const [wasStale, setWasStale] = useState(stale)
  // Only a code that stops applying here is announced, not one already stale on load
  const [announceStale, setAnnounceStale] = useState(false)
  if (stale !== wasStale) {
    setWasStale(stale)
    setAnnounceStale(stale)
    if (stale) {
      setOpen('promo-code')
    }
  }

  // Emptied once spoken, so reading the page finds the reason only in its row
  useEffect(() => {
    if (!announceStale) {
      return
    }
    const timer = setTimeout(
      () => setAnnounceStale(false),
      STALE_ANNOUNCEMENT_MS
    )
    return () => clearTimeout(timer)
  }, [announceStale])

  // The Remove button unmounts on success, so hand focus to the input that replaces it.
  useEffect(() => {
    if (!appliedCode && focusInputAfterRemove.current) {
      focusInputAfterRemove.current = false
      if (focusFellToPage()) {
        document.getElementById(inputId)?.focus()
      }
    }
  }, [appliedCode, inputId])

  // The form unmounts once a code applies, so hand focus to the code that replaces it.
  useEffect(() => {
    if (appliedCode && focusCodeAfterApply.current) {
      focusCodeAfterApply.current = false
      if (focusFellToPage()) {
        appliedCodeRef.current?.focus()
      }
    }
  }, [appliedCode])

  const handleRemove = async (discountCodeId: string) => {
    focusInputAfterRemove.current = true
    const result = await removeCode({ discountCodeId })
    if (!result.success) {
      focusInputAfterRemove.current = false
    }
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const trimmed = code.trim()
    if (!trimmed || isApplying) {
      return
    }

    focusCodeAfterApply.current = true
    const result = await applyCode({ code: trimmed })
    if (result.success) {
      setCode('')
    } else {
      focusCodeAfterApply.current = false
    }
  }

  return (
    <Accordion
      type='single'
      collapsible
      value={open}
      onValueChange={setOpen}
    >
      <AccordionItem
        value='promo-code'
        className='border-0'
      >
        <AccordionTrigger className='flex-none gap-1 p-0 text-sm/[1.6] font-normal text-gray-700 normal-case underline [&>svg]:ml-0'>
          {label}
        </AccordionTrigger>
        <AccordionContent className='pt-2 pb-0'>
          {appliedCode ? (
            <div className='flex items-center justify-between gap-4'>
              <span
                ref={appliedCodeRef}
                tabIndex={-1}
                className='text-sm text-gray-950 outline-none'
              >
                {appliedCode.applied
                  ? t('applied', { code: appliedCode.code })
                  : staleMessage}
              </span>
              <Button
                type='button'
                variant='tertiary'
                disabled={isRemoving}
                aria-label={t('removeAriaLabel', { code: appliedCode.code })}
                onClick={() => handleRemove(appliedCode.id)}
              >
                {t('remove')}
              </Button>
            </div>
          ) : (
            <form
              onSubmit={handleSubmit}
              className='flex w-full items-end gap-3'
              noValidate
            >
              <div className='flex-1'>
                <Label
                  htmlFor={inputId}
                  className='mb-1 text-sm text-gray-700'
                >
                  {t('label')}
                </Label>
                <TextInput
                  id={inputId}
                  name='promoCode'
                  placeholder={t('placeholder')}
                  value={code}
                  autoComplete='off'
                  // The icon reads as a clear button next to Apply; the border and message show the error.
                  hideStatusIcon
                  validationState={
                    feedback?.type === 'error' ? 'error' : 'none'
                  }
                  // readOnly, not disabled: disabling the focused input would drop keyboard focus.
                  readOnly={isApplying}
                  aria-describedby={
                    feedback?.type === 'error' ? errorId : undefined
                  }
                  // Inset ring: the accordion content clips overflow, so an outset ring is cut off.
                  className='h-12 rounded-full py-0 placeholder-gray-400 data-[keyboard-focus]:ring-offset-0 data-[keyboard-focus]:ring-inset'
                  onChange={(event) => {
                    setCode(event.target.value)
                    if (feedback) {
                      clearFeedback()
                    }
                  }}
                />
              </div>
              <Button
                type='submit'
                variant='secondary'
                scheme='black'
                className='focus-visible:focus-ring-inset'
                disabled={isApplying || code.trim().length === 0}
              >
                {t('apply')}
              </Button>
            </form>
          )}

          {/* Rendered unconditionally so assistive tech announces text changes. */}
          <p
            role='status'
            aria-live='polite'
            className='mt-2 text-sm text-green-700 empty:mt-0'
          >
            {successMessage}
          </p>
          <p
            id={errorId}
            role='alert'
            className='mt-2 text-sm text-red-600 empty:mt-0'
          >
            {feedback?.type === 'error' ? feedback.message : ''}
          </p>
        </AccordionContent>
        {/* Outside the content, which unmounts when collapsed: mounted before a code stops applying */}
        <p
          role='status'
          aria-live='polite'
          className='sr-only'
        >
          {announceStale ? staleMessage : ''}
        </p>
      </AccordionItem>
    </Accordion>
  )
}
