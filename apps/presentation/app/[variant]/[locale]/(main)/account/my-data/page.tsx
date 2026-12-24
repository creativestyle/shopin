import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { initRouteContext } from '@/lib/request-context/route-context'
import { CustomerData } from '@/features/customer/customer-data'
import { ChangeEmailForm } from '@/features/customer/customer-change-email-form'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ variant: string; locale: string }>
}): Promise<Metadata> {
  const { variant, locale } = await params
  initRouteContext({ variant, locale })
  const t = await getTranslations({ locale, namespace: 'account.myAccount' })
  return { title: t('personalDataLabel') }
}

export default async function Page({
  params,
}: {
  params: Promise<{ variant: string; locale: string }>
}) {
  const { variant, locale } = await params
  initRouteContext({ variant, locale })

  const t = await getTranslations('account.myAccount')

  return (
    <>
      <h2 className='sr-only'>{t('personalDataLabel')}</h2>
      <div className='flex flex-col gap-8'>
        <CustomerData />
        <ChangeEmailForm />
      </div>
    </>
  )
}
