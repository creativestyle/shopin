import { notFound } from 'next/navigation'
import { initRouteContext } from '@/lib/request-context/route-context'
import { PaymentPage } from '@/lib/integrations.generated'
import { PaymentStep } from './payment-step'
import { StandardContainer } from '@/components/ui/standard-container'
import { PageContent } from '@/components/layout/page-shell'

/** The payment page of the configured psp; none configured, or none with a page: 404. */
export default async function Page({
  params,
}: {
  params: Promise<{ variant: string; locale: string; paymentId: string }>
}) {
  const { variant, locale } = await params
  initRouteContext({ variant, locale })
  if (!PaymentPage) {
    notFound()
  }

  return (
    <PageContent className='flex flex-col'>
      <StandardContainer className='flex w-full flex-1 flex-col items-center justify-center py-8 pb-16 lg:py-16'>
        <PaymentStep PaymentPage={PaymentPage} />
      </StandardContainer>
    </PageContent>
  )
}
