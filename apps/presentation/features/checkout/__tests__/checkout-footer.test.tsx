import { render, screen } from '@testing-library/react'
import { CheckoutFooter } from '../checkout-footer'
import { getFooterLayout } from '@/features/content/get-layout'

jest.mock('@/features/content/get-layout', () => ({
  getFooterLayout: jest.fn(),
}))
jest.mock('next-intl/server', () => ({
  getTranslations: async (ns: string) => (key: string) => `${ns}.${key}`,
}))
jest.mock('@/features/cookie-consent/use-consent', () => ({
  useConsent: () => ({ openPreferences: jest.fn() }),
}))

describe('CheckoutFooter', () => {
  it("shows the CMS footer's copyright, as the main footer does", async () => {
    jest.mocked(getFooterLayout).mockResolvedValue({
      sections: [],
      legalLinks: [],
      copyright: '© Shop',
    })
    render(await CheckoutFooter())

    expect(screen.getByText('© Shop')).toBeInTheDocument()
    expect(screen.queryByText('legalBar.copyright')).not.toBeInTheDocument()
  })

  it('shows the translated copyright without CMS footer content', async () => {
    jest.mocked(getFooterLayout).mockResolvedValue(null)
    render(await CheckoutFooter())

    expect(screen.getByText('legalBar.copyright')).toBeInTheDocument()
  })
})
