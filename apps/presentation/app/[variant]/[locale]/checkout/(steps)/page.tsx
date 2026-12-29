import { initRouteContext } from '@/lib/request-context/route-context'
import { redirect } from '@/lib/navigation'
import { ensureCheckoutEntry } from '@/features/checkout/checkout-server-guard'
import { CartHydrationBoundary } from '@/features/cart/cart-hydration-boundary'
import { getStoreConfig } from '@/features/store-config/get-store-config-server'
import { offersSignIn } from '@/features/store-config/store-config-utils'
import { CheckoutEntryClient } from './checkout-entry-client'

export default async function Page({
  params,
}: {
  params: Promise<{ variant: string; locale: string }>
}) {
  const { variant, locale } = await params
  initRouteContext({ variant, locale })

  const cart = await ensureCheckoutEntry()

  // Without sign-in there is nothing to choose: guests go straight to billing
  if (!offersSignIn(await getStoreConfig())) {
    redirect({ href: '/checkout/billing', locale })
  }

  return (
    <CartHydrationBoundary cart={cart}>
      <CheckoutEntryClient />
    </CartHydrationBoundary>
  )
}
