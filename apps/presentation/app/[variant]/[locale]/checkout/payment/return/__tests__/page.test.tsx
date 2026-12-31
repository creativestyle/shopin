import { getTranslations } from 'next-intl/server'
import { generateMetadata } from '../page'

jest.mock('next-intl/server', () => ({
  setRequestLocale: jest.fn(),
  getTranslations: jest.fn(
    async ({ locale, namespace }: { locale: string; namespace: string }) =>
      (key: string) =>
        `${locale}:${namespace}.${key}`
  ),
}))

jest.mock('@/features/checkout/payment-return', () => ({
  PaymentReturn: () => null,
}))

describe('the payment return page', () => {
  it("says in its title, in the page's language, that the payment result is processed", async () => {
    const params = Promise.resolve({ variant: '~shop', locale: 'de' })

    expect(await generateMetadata({ params })).toEqual({
      title: 'de:checkout.paymentProcessing',
    })
    expect(getTranslations).toHaveBeenCalledTimes(1)
  })
})
