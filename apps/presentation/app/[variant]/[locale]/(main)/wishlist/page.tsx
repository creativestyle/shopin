import { initRouteContext } from '@/lib/request-context/route-context'
import { WishlistPage } from '@/features/wishlist/wishlist-page'
import { PageSchema } from '@core/contracts/product-collection/product-collection-page'
import { MIN_PAGE } from '@config/constants'

export const dynamic = 'force-dynamic'

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ variant: string; locale: string }>
  searchParams: Promise<{ page?: string | string[] }>
}) {
  const { variant, locale } = await params
  const { page: pageParam } = await searchParams
  initRouteContext({ variant, locale })
  // A page the BFF would refuse is page 1
  const page = PageSchema.catch(MIN_PAGE).parse(pageParam)

  return (
    <WishlistPage
      locale={locale}
      page={page}
    />
  )
}
