'use client'

import { cn } from '../../lib/utils'
import { Button } from '../ui/button'
import { useTranslations } from 'next-intl'
import { Link } from '@/lib/navigation'
import AccountIcon from '../../public/icons/account.svg'
import HeartIcon from '../../public/icons/heart.svg'
import CartIcon from '../../public/icons/cart.svg'
import { AccountIconBadge } from './account-icon-badge'
import { useAccountHref } from '@/features/account/use-account-href'
import { CartBadge } from '@/features/cart/cart-badge'
import { useStoreConfig } from '@/features/store-config/store-config-provider'
import { offersSignIn } from '@/features/store-config/store-config-utils'
import { WishlistBadge } from '@/features/wishlist/wishlist-badge'
import { LanguageSwitcher } from './language-switcher'

interface UserMenuWrapperProps {
  className?: string
}

export function UserMenuWrapper({ className }: UserMenuWrapperProps) {
  const t = useTranslations('userMenu')
  const { storeConfig } = useStoreConfig()

  return (
    <div className={cn('flex items-center gap-2 lg:gap-3', className)}>
      {/* Language Switcher */}
      <LanguageSwitcher />

      {/* Account: none in a shop without sign-in */}
      {offersSignIn(storeConfig) && <AccountLink label={t('account')} />}

      {/* Wishlist */}
      <Button
        variant='tertiary'
        scheme='black'
        className='relative h-6 min-w-6'
        size='auto'
        asChild
      >
        <Link href='/wishlist'>
          <HeartIcon className='size-6' />
          <span className='sr-only'>{t('wishlist')}</span>
          {/* Wishlist number badge - Positioned at bottom-right */}
          <WishlistBadge className='absolute right-0 bottom-0' />
        </Link>
      </Button>

      {/* Cart with number badge */}
      <Button
        variant='tertiary'
        scheme='black'
        className='relative h-6 min-w-6'
        size='auto'
        asChild
      >
        <Link href='/cart'>
          <CartIcon className='size-6' />
          <span className='sr-only'>{t('cart')}</span>
          {/* Cart number badge - Positioned at bottom-right */}
          <CartBadge className='absolute right-0 bottom-0' />
        </Link>
      </Button>
    </div>
  )
}

function AccountLink({ label }: { label: string }) {
  const accountHref = useAccountHref()

  return (
    <Button
      variant='tertiary'
      scheme='black'
      className='relative h-6 min-w-6'
      size='auto'
      asChild
    >
      <Link href={accountHref}>
        <AccountIconBadge>
          <AccountIcon className='size-6' />
        </AccountIconBadge>
        <span className='sr-only'>{label}</span>
      </Link>
    </Button>
  )
}
