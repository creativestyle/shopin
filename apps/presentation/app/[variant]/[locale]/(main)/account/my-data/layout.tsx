import type { ReactNode } from 'react'
import { getTranslations } from 'next-intl/server'
import { initRouteContext } from '@/lib/request-context/route-context'
import { AccountWrapper } from '@/features/account/account-wrapper'
import { MyDataNavigation } from '@/features/account/my-data-navigation'
import { MyDataSectionSlot } from '@/features/account/my-data-section-slot'
import {
  MY_DATA_SECTIONS,
  MyDataSectionKey,
} from '@/features/account/my-data-sections'
import { Breadcrumbs } from '@/components/ui/breadcrumbs'

const HEADING_ID = 'my-data-heading'

export default async function Layout({
  params,
  children,
}: {
  params: Promise<{ variant: string; locale: string }>
  children: ReactNode
}) {
  const { variant, locale } = await params
  initRouteContext({ variant, locale })

  const t = await getTranslations('account.myAccount')

  const myDataCrumbs = [
    { label: t('overviewLabel'), path: '/account' },
    { label: t('myDataLabel'), path: '/account/my-data' },
  ]
  // A section below My Data ends the trail as the current page
  const breadcrumbs = Object.fromEntries(
    MY_DATA_SECTIONS.map(({ segment, labelKey, href }) => [
      labelKey,
      <Breadcrumbs
        key={labelKey}
        crumbs={
          segment
            ? [...myDataCrumbs, { label: t(labelKey), path: href }]
            : myDataCrumbs
        }
        className='max-sm:hidden'
      />,
    ])
  ) as Record<MyDataSectionKey, ReactNode>

  return (
    <>
      <MyDataSectionSlot bySection={breadcrumbs} />
      <AccountWrapper activePage='my-data'>
        <div className='space-y-4'>
          <h1
            id={HEADING_ID}
            className='text-xl font-semibold'
          >
            {t('myDataLabel')}
          </h1>
          <MyDataNavigation labelledBy={HEADING_ID} />
          <div className='min-h-72 pt-8'>{children}</div>
        </div>
      </AccountWrapper>
    </>
  )
}
