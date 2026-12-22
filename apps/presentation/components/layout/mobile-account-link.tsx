'use client'

import { Link } from '@/lib/navigation'
import { cn } from '../../lib/utils'
import AccountIcon from '../../public/icons/account.svg'
import { AccountIconBadge } from './account-icon-badge'
import { useAccountHref } from '@/features/account/use-account-href'
import { useStoreConfig } from '@/features/store-config/store-config-provider'
import { offersSignIn } from '@/features/store-config/store-config-utils'

interface MobileAccountLinkProps {
  'className'?: string
  'aria-label': string
}

export function MobileAccountLink(props: MobileAccountLinkProps) {
  const { storeConfig } = useStoreConfig()

  // A shop without sign-in has no account
  return offersSignIn(storeConfig) ? <AccountLink {...props} /> : null
}

function AccountLink({
  className,
  'aria-label': ariaLabel,
}: MobileAccountLinkProps) {
  // Determine href based on login status
  const accountHref = useAccountHref()

  return (
    <Link
      href={accountHref}
      className={cn('relative', className)}
      aria-label={ariaLabel}
    >
      <AccountIconBadge>
        <AccountIcon className='size-6' />
      </AccountIconBadge>
    </Link>
  )
}
