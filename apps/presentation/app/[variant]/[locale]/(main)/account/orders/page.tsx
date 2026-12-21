import { getTranslations } from 'next-intl/server'
import { initRouteContext } from '@/lib/request-context/route-context'
import { AccountWrapper } from '@/features/account/account-wrapper'
import { Breadcrumbs } from '@/components/ui/breadcrumbs'
import { OrderHistoryList } from '@/features/order-history/order-history-list'
import { getStoreConfig } from '@/features/store-config/get-store-config-server'
import { SEARCH_PARAM_ORDER_WITH_RETURNS } from '@config/constants'

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ variant: string; locale: string }>
  searchParams: Promise<{ [SEARCH_PARAM_ORDER_WITH_RETURNS]?: string }>
}) {
  const { variant, locale } = await params
  initRouteContext({ variant, locale })
  // The list filtered by returns is what the navigation's returns link opens
  const showsReturns =
    (await searchParams)[SEARCH_PARAM_ORDER_WITH_RETURNS] === 'true' &&
    Boolean((await getStoreConfig()).returns)

  const t = await getTranslations('account.myAccount')
  const page = showsReturns
    ? {
        label: t('returnsLabel'),
        path: `/account/orders?${SEARCH_PARAM_ORDER_WITH_RETURNS}=true`,
      }
    : { label: t('ordersLabel'), path: '/account/orders' }
  const breadcrumbs = [{ label: t('overviewLabel'), path: '/account' }, page]

  return (
    <>
      <Breadcrumbs
        crumbs={breadcrumbs}
        className='max-sm:hidden'
      />
      <AccountWrapper activePage={showsReturns ? 'returns' : 'orders'}>
        <div className='space-y-4'>
          <h1 className='text-xl font-semibold'>{page.label}</h1>
          <OrderHistoryList />
        </div>
      </AccountWrapper>
    </>
  )
}
