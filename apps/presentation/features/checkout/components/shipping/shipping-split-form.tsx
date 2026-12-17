'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import {
  SHIPPING_SPLIT_MAX_ADDRESSES,
  type LineItemResponse,
} from '@core/contracts/cart/cart'
import type { AddressBase } from '@core/contracts/address/address-base'
import type { AddressResponse } from '@core/contracts/customer/address'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Select } from '@/components/ui/select'
import { QuantitySwitcher } from '@/components/ui/quantity-switcher/quantity-switcher'
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { AddressForm } from '@/features/address/address-form'
import { getAddressFormDefaultValues } from '@/features/address/address-utils'
import { useFormatAddressLines } from '@/features/address/use-format-address-lines'
import { useCart } from '@/features/cart/cart-use-cart'
import { useCustomer } from '@/features/customer/customer-use-customer'
import { useCustomerAddresses } from '@/features/customer/customer-use-customer-addresses'
import { useStoreConfig } from '@/features/store-config/store-config-provider'
import { useCheckoutNavigation } from '../checkout-steps-frame/use-checkout-navigation'
import { AddressStepContinueButton } from '../address-step/address-step-continue-button'
import { useShippingSplit } from '../../hooks/use-shipping-split'
import {
  assignedQuantity,
  draftProblems,
  initialDraft,
  nextDraftKey,
  toSplitRequest,
  type SplitDraftEntry,
  type SplitDraftProblem,
} from './shipping-split-draft'

const ADDRESS_FORM_ID = 'shipping-split-address-form'

/** A line as the shopper knows it: its name and the values that tell its variant apart. */
function lineLabel(item: LineItemResponse): string {
  const variant = item.variantAttributes?.map(({ value }) => value).join(', ')
  return variant ? `${item.name} (${variant})` : item.name
}

function AddressLines({ address }: { address?: AddressBase }) {
  const lines = useFormatAddressLines(address)
  return (
    <div className='space-y-1 text-sm text-gray-700'>
      {lines.map((line, index) => (
        <p key={index}>{line}</p>
      ))}
    </div>
  )
}

/** The cart's items split over two or more addresses: an address and a quantity of each item per address. */
export function ShippingSplitForm() {
  const t = useTranslations('checkout.shipping.split')
  const { cart } = useCart()
  const { isLoggedIn, customer } = useCustomer()
  const { addresses: savedAddresses } = useCustomerAddresses(isLoggedIn)
  const { storeConfig } = useStoreConfig()
  const { handleNextStep } = useCheckoutNavigation('shipping')
  const { handleSetShippingSplit, isPending } = useShippingSplit()
  const problemsId = useId()

  const [entries, setEntries] = useState<SplitDraftEntry[]>(() =>
    cart ? initialDraft(cart, storeConfig.shippingCountries) : []
  )
  const [savedIds, setSavedIds] = useState<Record<string, string>>({})
  const [editingKey, setEditingKey] = useState<string | null>(null)
  const [shownProblems, setShownProblems] = useState<SplitDraftProblem[]>([])
  const addButtonRef = useRef<HTMLButtonElement>(null)
  const problemsRef = useRef<HTMLDivElement>(null)
  // The button that opened the address sheet, focused again when it closes
  const sheetOpenerRef = useRef<HTMLElement | null>(null)

  const lineItems = cart?.lineItems ?? []
  const shippable = savedAddresses.filter(
    (a: AddressResponse) =>
      !a.country || storeConfig.shippingCountries.includes(a.country)
  )

  const update = (key: string, change: Partial<SplitDraftEntry>) =>
    setEntries((current) =>
      current.map((entry) =>
        entry.key === key ? { ...entry, ...change } : entry
      )
    )

  const setQuantity = (key: string, lineItemId: string, quantity: number) =>
    setEntries((current) =>
      current.map((entry) =>
        entry.key === key
          ? {
              ...entry,
              quantities: { ...entry.quantities, [lineItemId]: quantity },
            }
          : entry
      )
    )

  // The removed address's button had focus: it goes to the add button once the list re-rendered (with 10 addresses
  // the button only appears then)
  const focusAddAfterRemoval = useRef(false)
  useEffect(() => {
    if (focusAddAfterRemoval.current) {
      focusAddAfterRemoval.current = false
      addButtonRef.current?.focus()
    }
  }, [entries])

  const removeEntry = (key: string) => {
    focusAddAfterRemoval.current = true
    setEntries((current) => current.filter((entry) => entry.key !== key))
  }

  const nameOf = (lineItemId: string) => {
    const item = lineItems.find(({ id }) => id === lineItemId)
    return item ? lineLabel(item) : lineItemId
  }

  const problemText = (problem: SplitDraftProblem) => {
    switch (problem.kind) {
      case 'noAddress':
        return t('errors.noAddress', { number: problem.number })
      case 'incompleteAddress':
        return t('errors.incompleteAddress', { number: problem.number })
      case 'noItems':
        return t('errors.noItems', { number: problem.number })
      case 'unassigned':
        return t('errors.unassigned', {
          name: nameOf(problem.lineItemId),
          count: problem.count,
        })
      case 'overAssigned':
        return t('errors.overAssigned', { name: nameOf(problem.lineItemId) })
    }
  }

  const handleContinue = async () => {
    const problems = draftProblems(entries, lineItems)
    setShownProblems(problems)
    if (problems.length > 0) {
      problemsRef.current?.focus()
      return
    }
    const updated = await handleSetShippingSplit(toSplitRequest(entries))
    if (updated) {
      handleNextStep()
    }
  }

  const editing = entries.find(({ key }) => key === editingKey)
  const editingNumber = entries.findIndex(({ key }) => key === editingKey) + 1

  return (
    <>
      {entries.map((entry, index) => {
        const number = index + 1
        const headingId = `${problemsId}-${entry.key}`
        return (
          <Card
            key={entry.key}
            scheme='gray'
            className='mb-4 p-6'
          >
            <section aria-labelledby={headingId}>
              <div className='mb-4 flex items-start justify-between gap-4'>
                <h3
                  id={headingId}
                  className='text-base font-bold text-gray-950'
                >
                  {t('addressHeading', { number })}
                </h3>
                {index >= 2 && (
                  <Button
                    variant='tertiary'
                    scheme='black'
                    size='auto'
                    onClick={() => removeEntry(entry.key)}
                  >
                    {t('removeAddress', { number })}
                  </Button>
                )}
              </div>

              <div className='mb-4 flex flex-col gap-3'>
                {shippable.length > 0 && (
                  <Select
                    label={t('savedAddress')}
                    value={savedIds[entry.key]}
                    options={shippable.map((address) => ({
                      value: address.id ?? '',
                      label: [
                        `${address.firstName ?? ''} ${address.lastName ?? ''}`.trim(),
                        address.streetName,
                        address.city,
                      ]
                        .filter(Boolean)
                        .join(', '),
                    }))}
                    onValueChange={(id) => {
                      setSavedIds((current) => ({
                        ...current,
                        [entry.key]: id,
                      }))
                      update(entry.key, {
                        address: shippable.find((a) => a.id === id),
                      })
                    }}
                  />
                )}
                <AddressLines address={entry.address} />
                <Button
                  variant='secondary'
                  className='w-full sm:w-auto sm:self-start'
                  onClick={(event) => {
                    sheetOpenerRef.current = event.currentTarget
                    setEditingKey(entry.key)
                  }}
                >
                  {entry.address ? t('changeAddress') : t('enterAddress')}
                </Button>
              </div>

              <h4 className='mb-2 text-sm font-bold text-gray-950'>
                {t('itemsHeading', { number })}
              </h4>
              <ul className='space-y-3'>
                {lineItems.map((item) => {
                  const value = entry.quantities[item.id] ?? 0
                  const others = assignedQuantity(entries, item.id) - value
                  return (
                    <li
                      key={item.id}
                      className='flex items-center justify-between gap-4'
                    >
                      <div className='text-sm text-gray-950'>
                        <p>{lineLabel(item)}</p>
                        <p className='text-gray-600'>
                          {t('assigned', {
                            assigned: assignedQuantity(entries, item.id),
                            quantity: item.quantity,
                          })}
                        </p>
                      </div>
                      <QuantitySwitcher
                        value={value}
                        min={0}
                        max={Math.max(value, item.quantity - others)}
                        ariaLabel={t('quantityLabel', {
                          name: lineLabel(item),
                          number,
                        })}
                        onDecrease={() =>
                          setQuantity(
                            entry.key,
                            item.id,
                            Math.max(0, value - 1)
                          )
                        }
                        onIncrease={() =>
                          setQuantity(entry.key, item.id, value + 1)
                        }
                        onChange={(next) =>
                          setQuantity(entry.key, item.id, next)
                        }
                      />
                    </li>
                  )
                })}
              </ul>
            </section>
          </Card>
        )
      })}

      {entries.length < SHIPPING_SPLIT_MAX_ADDRESSES && (
        <Button
          ref={addButtonRef}
          variant='secondary'
          className='w-full'
          onClick={() =>
            setEntries((current) => [
              ...current,
              { key: nextDraftKey(current), quantities: {} },
            ])
          }
        >
          {t('addAddress')}
        </Button>
      )}

      {/* Mounted before it has content, so the problems are announced when they appear */}
      <div
        ref={problemsRef}
        tabIndex={-1}
        aria-live='assertive'
        className='mt-4 text-sm text-red-700 outline-none'
      >
        {shownProblems.length > 0 && (
          <ul className='list-disc space-y-1 pl-5'>
            {shownProblems.map((problem, index) => (
              <li key={index}>{problemText(problem)}</li>
            ))}
          </ul>
        )}
      </div>

      <AddressStepContinueButton
        stepId='shipping'
        addressType='shipping'
        isPending={isPending}
        onClick={handleContinue}
      />

      <Sheet
        open={editing !== undefined}
        onOpenChange={(open) => !open && setEditingKey(null)}
      >
        <SheetContent
          className='w-full max-w-2xl overflow-y-auto'
          restoreFocusRef={sheetOpenerRef}
          aria-describedby={undefined}
        >
          <SheetHeader>
            <SheetTitle>
              {t('addressFormTitle', { number: editingNumber })}
            </SheetTitle>
          </SheetHeader>
          <SheetBody>
            {editing && (
              <AddressForm
                key={editing.key}
                formId={ADDRESS_FORM_ID}
                countries={storeConfig.shippingCountries}
                defaultValues={getAddressFormDefaultValues(
                  editing.address as AddressResponse | undefined,
                  isLoggedIn ? customer : undefined
                )}
                onSubmit={(address) => {
                  update(editing.key, { address })
                  // An address typed in is no saved one
                  setSavedIds((current) => {
                    const rest = { ...current }
                    delete rest[editing.key]
                    return rest
                  })
                  setEditingKey(null)
                }}
              />
            )}
          </SheetBody>
          <SheetFooter>
            <Button
              type='submit'
              form={ADDRESS_FORM_ID}
              className='w-full'
            >
              {t('useAddress')}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </>
  )
}
