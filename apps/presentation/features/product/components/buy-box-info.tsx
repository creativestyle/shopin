import React from 'react'
import ReturnsIcon from '@/public/icons/returns.svg'
import DeliveryTruckIcon from '@/public/icons/delivery-truck.svg'

export interface BuyBoxInfoProps {
  deliveryEstimate?: string
  className?: string
  // Both left out while returns are off
  returnsPolicyLabel?: string
  returnCostLabel?: string
}

export const BuyBoxInfo: React.FC<BuyBoxInfoProps> = ({
  deliveryEstimate,
  className,
  returnsPolicyLabel,
  returnCostLabel,
}) => {
  if (!deliveryEstimate && !returnsPolicyLabel && !returnCostLabel) {
    return null
  }

  return (
    <div className={className}>
      {/* Availability */}
      <div className='mt-3 flex flex-col gap-2 text-sm/[1.6] text-gray-950'>
        {deliveryEstimate && (
          <div className='flex items-center gap-3'>
            <span
              className='flex size-6 shrink-0 items-center justify-center'
              aria-hidden
            >
              <span className='size-2 rounded-full bg-success' />
            </span>
            <span>{deliveryEstimate}</span>
          </div>
        )}
      </div>

      {(returnsPolicyLabel || returnCostLabel) && (
        <>
          {/* Separator between availability and benefits */}
          <div className='my-3 h-px bg-gray-200' />

          {/* Benefits */}
          <div className='flex flex-col gap-3 text-sm/[1.6] text-gray-950'>
            {returnsPolicyLabel && (
              <div className='flex items-center gap-3'>
                <span
                  className='flex size-6 shrink-0 items-center justify-center text-gray-950'
                  aria-hidden
                >
                  <ReturnsIcon className='size-full' />
                </span>
                <span>{returnsPolicyLabel}</span>
              </div>
            )}
            {returnCostLabel && (
              <div className='flex items-center gap-3'>
                <span
                  className='flex size-6 shrink-0 items-center justify-center text-gray-950'
                  aria-hidden
                >
                  <DeliveryTruckIcon className='size-full' />
                </span>
                <span>{returnCostLabel}</span>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
