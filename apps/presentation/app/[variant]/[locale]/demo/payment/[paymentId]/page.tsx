import { notFound } from 'next/navigation'
import { initRouteContext } from '@/lib/request-context/route-context'
import { PaymentPage } from '@/lib/integrations.generated'
import { PageContent } from '@/components/layout/page-shell'

/** The payment page of the configured psp; none configured, or none with a page: 404. */
export default async function Page({
  params,
}: {
  params: Promise<{ variant: string; locale: string; paymentId: string }>
}) {
  const { variant, locale, paymentId } = await params
  initRouteContext({ variant, locale })
  if (!PaymentPage) {
    notFound()
  }

  return (
    <PageContent className='flex flex-col bg-gray-50'>
      <PaymentPage
        paymentId={paymentId}
        locale={locale}
      />
    </PageContent>
  )
}
