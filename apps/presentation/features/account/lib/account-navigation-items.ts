import AppIcon from '@/public/icons/app.svg'
import CartIcon from '@/public/icons/cart.svg'
import ReturnsIcon from '@/public/icons/returns.svg'
import UserIdIcon from '@/public/icons/user-id.svg'
import { ComponentType, SVGProps } from 'react'
import { SEARCH_PARAM_ORDER_WITH_RETURNS } from '@config/constants'

type TranslationKey =
  | 'overviewLabel'
  | 'ordersLabel'
  | 'returnsLabel'
  | 'myDataLabel'
type DescriptionTranslationKey =
  | 'ordersDescription'
  | 'returnsDescription'
  | 'myDataDescription'

export type AccountPageKey = 'overview' | 'orders' | 'returns' | 'my-data'

export type IconComponent = ComponentType<SVGProps<SVGSVGElement>>

export interface AccountNavigationItem {
  href: string
  translationKeys: {
    label: TranslationKey
    description?: DescriptionTranslationKey
  }
  icon: IconComponent
}

export const ACCOUNT_NAVIGATION_ITEMS: Record<
  AccountPageKey,
  AccountNavigationItem
> = {
  'overview': {
    href: '/account',
    translationKeys: {
      label: 'overviewLabel',
    },
    icon: AppIcon,
  },
  'orders': {
    href: '/account/orders',
    translationKeys: {
      label: 'ordersLabel',
      description: 'ordersDescription',
    },
    icon: CartIcon,
  },
  // The order list filtered by returns; shown only while returns are on
  'returns': {
    href: `/account/orders?${SEARCH_PARAM_ORDER_WITH_RETURNS}=true`,
    translationKeys: {
      label: 'returnsLabel',
      description: 'returnsDescription',
    },
    icon: ReturnsIcon,
  },
  'my-data': {
    href: '/account/my-data',
    translationKeys: {
      label: 'myDataLabel',
      description: 'myDataDescription',
    },
    icon: UserIdIcon,
  },
} as const
