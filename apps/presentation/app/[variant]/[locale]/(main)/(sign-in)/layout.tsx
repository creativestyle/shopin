import type { ReactNode } from 'react'
import { notFound } from 'next/navigation'
import { initRouteContext } from '@/lib/request-context/route-context'
import { getStoreConfig } from '@/features/store-config/get-store-config-server'
import { offersSignIn } from '@/features/store-config/store-config-utils'

/** Sign-in, sign-up and the password pages: a shop without sign-in has none (404). */
export default async function Layout({
  params,
  children,
}: {
  params: Promise<{ variant: string; locale: string }>
  children: ReactNode
}) {
  const { variant, locale } = await params
  initRouteContext({ variant, locale })

  if (!offersSignIn(await getStoreConfig())) {
    notFound()
  }

  return children
}
