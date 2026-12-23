'use client'

import { Link } from '@/lib/navigation'
import { cn } from '../../lib/utils'
import AccountIcon from '../../public/icons/account.svg'
import { AccountIconBadge } from './account-icon-badge'
import { useAccountHref } from '@/features/account/use-account-href'

interface MobileAccountLinkProps {
  className?: string
  label: string
}

export function MobileAccountLink({
  className,
  label,
}: MobileAccountLinkProps) {
  // Determine href based on login status
  const accountHref = useAccountHref()

  return (
    <Link
      href={accountHref}
      className={cn('relative', className)}
    >
      {/* Text, not aria-label, so the badge's signed-in text joins the name */}
      <span className='sr-only'>{label}</span>
      <AccountIconBadge>
        <AccountIcon className='size-6' />
      </AccountIconBadge>
    </Link>
  )
}
