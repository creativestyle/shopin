import { initRouteContext } from '@/lib/request-context/route-context'
import { MockedPaymentStep } from './mocked-payment-step'
import { StandardContainer } from '@/components/ui/standard-container'
import { PageContent } from '@/components/layout/page-shell'

export default async function Page({
  params,
}: {
  params: Promise<{ variant: string; locale: string; paymentId: string }>
}) {
  const { variant, locale } = await params
  initRouteContext({ variant, locale })

  return (
    <PageContent className='flex flex-col'>
      <StandardContainer className='flex w-full flex-1 flex-col items-center justify-center py-8 pb-16 lg:py-16'>
        <MockedPaymentStep />
      </StandardContainer>
    </PageContent>
  )
}
