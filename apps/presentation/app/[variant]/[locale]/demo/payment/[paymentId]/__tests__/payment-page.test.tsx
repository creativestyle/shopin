/**
 * @jest-environment node
 */
import type { ReactElement } from 'react'

jest.mock('next/navigation', () => ({
  notFound: jest.fn(() => {
    throw new Error('NEXT_NOT_FOUND')
  }),
}))

jest.mock('next-intl/server', () => ({
  setRequestLocale: jest.fn(),
  getTranslations: jest.fn(async () => (key: string) => key),
}))

const params = Promise.resolve({
  variant: '~shop',
  locale: 'en',
  paymentId: 'p-1',
})

/** The route with the given storefront wiring (what setup writes): no psp page, or one. */
async function routeWith(PaymentPage: unknown) {
  jest.resetModules()
  jest.doMock('@/lib/integrations.generated', () => ({ PaymentPage }))
  const { default: Page } = await import('../page')
  const { notFound } = await import('next/navigation')
  return { Page, notFound }
}

describe('/demo/payment/[paymentId]', () => {
  it('answers 404 when the configured psp brings no payment page', async () => {
    const { Page, notFound } = await routeWith(null)

    await expect(Page({ params })).rejects.toThrow('NEXT_NOT_FOUND')
    expect(notFound).toHaveBeenCalled()
  })

  it("renders the configured psp's page for the payment and the locale", async () => {
    const PaymentPage = () => null
    const { Page, notFound } = await routeWith(PaymentPage)

    const page = (await Page({ params })) as ReactElement<{
      children: ReactElement<{ paymentId: string; locale: string }>
    }>

    expect(notFound).not.toHaveBeenCalled()
    expect(page.props.children.type).toBe(PaymentPage)
    expect(page.props.children.props).toEqual({
      paymentId: 'p-1',
      locale: 'en',
    })
  })
})
