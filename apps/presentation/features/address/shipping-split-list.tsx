'use client'

import { useId } from 'react'
import { useTranslations } from 'next-intl'
import type {
  LineItemResponse,
  SplitShippingResponse,
} from '@core/contracts/cart/cart'
import { useFormatAddressLines } from './use-format-address-lines'

interface ShippingSplitListProps {
  shippingSplit: readonly SplitShippingResponse[]
  lineItems: readonly LineItemResponse[]
  // Each address's method; off where the method is shown on its own
  showMethods?: boolean
  // One level below the heading the list sits under
  headingLevel?: 'h3' | 'h4' | 'h5'
}

function lineLabel(item: LineItemResponse | undefined, fallback: string) {
  if (!item) {
    return fallback
  }
  const variant = item.variantAttributes?.map(({ value }) => value).join(', ')
  return variant ? `${item.name} (${variant})` : item.name
}

function SplitEntry({
  entry,
  number,
  lineItems,
  showMethods,
  headingLevel: Heading,
}: {
  entry: SplitShippingResponse
  number: number
  lineItems: readonly LineItemResponse[]
  showMethods: boolean
  headingLevel: 'h3' | 'h4' | 'h5'
}) {
  const t = useTranslations('shippingSplit')
  const headingId = useId()
  const addressLines = useFormatAddressLines(entry.address)

  return (
    <section aria-labelledby={headingId}>
      <Heading
        id={headingId}
        className='mb-1 text-sm font-bold text-gray-950'
      >
        {t('heading', { number })}
      </Heading>
      <div className='space-y-1 text-sm text-gray-700'>
        {addressLines.map((line, index) => (
          <p key={index}>{line}</p>
        ))}
      </div>
      {showMethods && entry.shippingInfo && (
        <p className='mt-1 text-sm text-gray-700'>
          {t('method', { name: entry.shippingInfo.shippingMethodName })}
        </p>
      )}
      <ul className='mt-2 space-y-1 text-sm text-gray-950'>
        {entry.lines.map(({ lineItemId, quantity }) => (
          <li key={lineItemId}>
            {t('line', {
              quantity,
              name: lineLabel(
                lineItems.find(({ id }) => id === lineItemId),
                lineItemId
              ),
            })}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Which quantity of which item goes to which address, each address with its delivery method. */
export function ShippingSplitList({
  shippingSplit,
  lineItems,
  showMethods = true,
  headingLevel = 'h3',
}: ShippingSplitListProps) {
  return (
    <div className='space-y-4'>
      {shippingSplit.map((entry, index) => (
        <SplitEntry
          key={entry.key}
          entry={entry}
          number={index + 1}
          lineItems={lineItems}
          showMethods={showMethods}
          headingLevel={headingLevel}
        />
      ))}
    </div>
  )
}
