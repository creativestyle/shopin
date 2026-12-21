'use client'

import { useTranslations } from 'next-intl'
import { useCheckoutCompleteOrder } from './hooks/use-checkout-complete-order'
import { LoadingSpinner } from '@/components/ui/loading-spinner'
import { CartPreview } from '@/features/cart/cart-preview'
import { useFormatAddressLines } from '@/features/address/use-format-address-lines'
import { ErrorDisplay } from '@/components/ui/error-display'
import { Divider } from '@/components/ui/divider'
import CheckmarkIcon from '@/public/icons/checkmark.svg'
import { ShippingSplitList } from '@/features/address/shipping-split-list'

interface CheckoutCompleteProps {
  orderId?: string
  token?: string
}

export function CheckoutComplete({ orderId, token }: CheckoutCompleteProps) {
  const t = useTranslations('checkout.complete')
  const tAll = useTranslations()
  const summaryHeadingId = 'checkout-complete-order-summary-heading'
  const { order, isLoading, error, isValid } = useCheckoutCompleteOrder({
    orderId,
    token,
  })

  // The name is in the request's language; falls back to the translated label
  const paymentMethodName = order?.paymentInfo?.name || t('paymentMethod')

  // Format shipping address
  const shippingAddressLines = useFormatAddressLines(order?.shippingAddress)

  // Show loading state while validating security checks or loading order
  if (!isValid || isLoading) {
    return (
      <div className='flex min-h-[70vh] flex-col items-center justify-center'>
        <LoadingSpinner className='size-8' />
        <p className='mt-4 text-sm text-gray-600'>{tAll('common.loading')}</p>
      </div>
    )
  }

  // Show error state for entire component
  if (error || !order) {
    return (
      <div className='flex min-h-[70vh] flex-col items-center justify-center'>
        <ErrorDisplay centered>{t('loadError')}</ErrorDisplay>
      </div>
    )
  }

  return (
    <div className='flex flex-col items-center'>
      {/* Checkmark Icon */}
      <div className='mb-6 flex h-16 w-16 items-center justify-center rounded-full border border-gray-200 bg-white'>
        <CheckmarkIcon className='h-8 w-8 text-gray-700' />
      </div>

      {/* Thank You Message */}
      <h1 className='mb-4 text-center text-2xl font-bold text-gray-950'>
        {t('thankYou')}
      </h1>

      {/* Order Confirmation Text */}
      <p className='mb-8 text-center text-sm text-gray-600'>
        {t('confirmationMessage', {
          orderNumber: order.orderNumber,
          email: order.email || '',
        })}
      </p>

      {/* Order Details - Two Column Layout */}
      <div className='grid w-full grid-cols-1 gap-8 lg:grid-cols-[5fr_3fr]'>
        {/* Left Column - Shipping and Payment Information */}
        <div className='w-full self-start rounded-lg border border-gray-200 bg-white p-6'>
          <h2 className='mb-6 text-lg/[1.1] font-bold text-gray-950'>
            {t('orderDetails')}
          </h2>
          <div className='text-sm font-normal text-gray-700'>
            <p className='mb-4 text-sm font-bold text-gray-950'>
              {t('orderNumber', { orderNumber: order.orderNumber })}
            </p>
            {order.shippingInfo?.deliveryTime && (
              <p className='mb-6 text-sm font-bold text-green-700'>
                {t('deliveryTime', { time: order.shippingInfo.deliveryTime })}
              </p>
            )}
            <div className='mb-6'>
              <Divider />
            </div>
            {order.shippingSplit?.length ? (
              <div className='grid grid-cols-1 gap-6 lg:grid-cols-3'>
                <div className='lg:col-span-2'>
                  <p className='mb-2 text-sm font-bold text-gray-950'>
                    {t('delivery')}
                  </p>
                  <ShippingSplitList
                    shippingSplit={order.shippingSplit}
                    lineItems={order.lineItems}
                  />
                </div>
                <div>
                  <p className='mb-2 text-sm font-bold text-gray-950'>
                    {t('payment')}
                  </p>
                  <p>{paymentMethodName}</p>
                </div>
              </div>
            ) : (
              <div className='grid grid-cols-1 gap-6 lg:grid-cols-3'>
                <div>
                  <p className='mb-2 text-sm font-bold text-gray-950'>
                    {t('delivery')}
                  </p>
                  {shippingAddressLines.length > 0 ? (
                    <div className='space-y-1'>
                      {shippingAddressLines.map((line, index) => (
                        <p key={index}>{line}</p>
                      ))}
                    </div>
                  ) : (
                    <p>
                      {t('deliveryAddress', {
                        name: '',
                        address: '',
                        city: '',
                        country: '',
                      })}
                    </p>
                  )}
                </div>
                <div>
                  <p className='mb-2 text-sm font-bold text-gray-950'>
                    {t('deliveryMethod')}
                  </p>
                  <p>
                    {order.shippingInfo?.shippingMethodName ||
                      t('deliveryMethodDetails')}
                  </p>
                </div>
                <div>
                  <p className='mb-2 text-sm font-bold text-gray-950'>
                    {t('payment')}
                  </p>
                  <p>{paymentMethodName}</p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column - Order Summary */}
        <section
          aria-labelledby={summaryHeadingId}
          className='lg:sticky lg:top-[calc(var(--top-bar-height,0px)+2rem)] lg:h-fit'
        >
          <div className='w-full rounded-lg border border-gray-200 bg-white p-6 lg:max-h-[calc(100vh-var(--top-bar-height,0px)-4rem)] lg:overflow-y-auto'>
            <h2
              id={summaryHeadingId}
              className='mb-6 text-lg/[1.1] font-bold text-gray-950'
            >
              {t('orderSummary')}
            </h2>
            <CartPreview
              cart={order}
              showPromoCode={false}
            />
          </div>
        </section>
      </div>
    </div>
  )
}
