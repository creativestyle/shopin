import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { initRouteContext } from '@/lib/request-context/route-context'
import { ChangePasswordForm } from '@/features/customer/customer-change-password-form'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ variant: string; locale: string }>
}): Promise<Metadata> {
  const { variant, locale } = await params
  initRouteContext({ variant, locale })
  const t = await getTranslations({ locale, namespace: 'account.myAccount' })
  return { title: t('changePasswordLabel') }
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
      <h2 className='sr-only'>{t('changePasswordLabel')}</h2>
      <ChangePasswordForm />
    </>
  )
}
