'use client'

import type { Ref } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Link } from '@/lib/navigation'
import { useCustomer } from '@/features/customer/customer-use-customer'
import { useStoreConfig } from '@/features/store-config/store-config-provider'
import { offersSignIn } from '@/features/store-config/store-config-utils'

export function EmptyCart({
  messageRef,
}: {
  messageRef?: Ref<HTMLParagraphElement>
}) {
  const t = useTranslations('cart.empty')
  const signIn = offersSignIn(useStoreConfig().storeConfig)
  const { isLoggedIn, isLoading } = useCustomer()
  const showSignIn = signIn && !isLoading && !isLoggedIn

  return (
    <div className='flex w-full flex-col items-center px-0'>
      <p
        ref={messageRef}
        tabIndex={-1}
        className='mb-6 px-0 text-center text-base leading-relaxed text-gray-700 outline-none'
      >
        {/* Without sign-in there is no account to look in */}
        {signIn ? t('message') : t('title')}
      </p>

      <div className='flex items-center gap-3 lg:gap-4'>
        <Button
          variant='secondary'
          scheme='black'
          className='flex-1 text-center lg:flex-none'
          asChild
        >
          <Link href='/'>{t('continueShopping')}</Link>
        </Button>
        {showSignIn && (
          <Button
            variant='primary'
            scheme='red'
            className='flex-1 text-center lg:flex-none'
            asChild
          >
            <Link href='/sign-in'>{t('signIn')}</Link>
          </Button>
        )}
      </div>
    </div>
  )
}
