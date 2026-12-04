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

const PaymentStep = () => null

const params = Promise.resolve({
  variant: '~shop',
  locale: 'en',
  paymentId: 'p-1',
})

/** The route with the given storefront wiring (what setup writes): no psp page, or one. */
async function routeWith(PaymentPage: unknown) {
  jest.resetModules()
  jest.doMock('@/lib/integrations.generated', () => ({ PaymentPage }))
  jest.doMock('../payment-step', () => ({ PaymentStep }))
  const { default: Page } = await import('../page')
  const { notFound } = await import('next/navigation')
  return { Page, notFound }
}

describe('/demo/mocked-payment-step/[paymentId]', () => {
  it('answers 404 when the configured psp brings no payment page', async () => {
    const { Page, notFound } = await routeWith(null)

    await expect(Page({ params })).rejects.toThrow('NEXT_NOT_FOUND')
    expect(notFound).toHaveBeenCalled()
  })

  it("renders the configured psp's payment step", async () => {
    const PaymentPage = () => null
    const { Page, notFound } = await routeWith(PaymentPage)

    const page = (await Page({ params })) as ReactElement<{
      children: ReactElement<{
        children: ReactElement<{ PaymentPage: unknown }>
      }>
    }>

    expect(notFound).not.toHaveBeenCalled()
    const step = page.props.children.props.children
    expect(step.type).toBe(PaymentStep)
    expect(step.props.PaymentPage).toBe(PaymentPage)
  })
})
