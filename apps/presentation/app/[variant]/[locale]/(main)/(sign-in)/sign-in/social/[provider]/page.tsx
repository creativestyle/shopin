import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { initRouteContext } from '@/lib/request-context/route-context'
import { StandardContainer } from '@/components/ui/standard-container'
import { SocialSignInReturn } from '@/features/auth/auth-social-sign-in-return'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ variant: string; locale: string }>
}): Promise<Metadata> {
  const { variant, locale } = await params
  initRouteContext({ variant, locale })
  const t = await getTranslations({ locale, namespace: 'account.socialSignIn' })
  // The provider's one-time answer is in this page's URL: nothing it loads may learn it
  return { title: t('title'), referrer: 'no-referrer' }
}

/** Where a social provider returns the shopper (SOCIAL_SIGN_IN_RETURN_PATH in @config/constants). */
export default async function Page({
  params,
}: {
  params: Promise<{ variant: string; locale: string; provider: string }>
}) {
  const { variant, locale, provider } = await params
  initRouteContext({ variant, locale })

  const t = await getTranslations('account.socialSignIn')

  return (
    <StandardContainer className='py-4 pb-16'>
      <div className='mx-auto mt-10 flex w-full max-w-md flex-col items-center px-3 sm:px-6'>
        <h1 className='mb-6 w-full text-center text-2xl/[1.1] font-normal text-gray-950'>
          {t('title')}
        </h1>
        <SocialSignInReturn provider={provider} />
      </div>
    </StandardContainer>
  )
}
