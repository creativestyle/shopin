import path from 'node:path'
import { screen } from '@testing-library/react'
import type { CmsLinkResponse } from '@core/contracts/content/cms-link'
import { CustomerServiceBlock } from '../footer/customer-service-block'
import { renderInLocale, type TestLocale } from '@/test-utils/intl'

jest.unmock('next-intl')
// The real locale-aware Link, which jest.config swaps for next/link: it adds the locale prefix
jest.mock('next-intl/navigation', () =>
  jest.requireActual(
    path.join(
      path.dirname(require.resolve('next-intl')),
      'navigation.react-client.js'
    )
  )
)

function renderBlock(
  customerService: { phone?: string; contactUs?: CmsLinkResponse },
  locale: TestLocale = 'en'
) {
  renderInLocale(
    <CustomerServiceBlock
      customerService={{ title: 'Customer service', ...customerService }}
    />,
    locale
  )
}

describe('CustomerServiceBlock', () => {
  it.each([
    ['+49 30 23125 456', 'tel:+493023125456'],
    ['+49 (0) 30 23125-456', 'tel:+493023125456'],
    ['+49 (0)30 / 231 25 456', 'tel:+493023125456'],
    ['+49-(0)30-23125-456', 'tel:+493023125456'],
    ['0049 (0)30 23125 456', 'tel:00493023125456'],
    ['030 23125 456', 'tel:03023125456'],
    ['(0)30 23125 456', 'tel:03023125456'],
    ['+1 (555) 010-0199', 'tel:+15550100199'],
    ['115', 'tel:115'],
  ])('dials every digit of %s', (phone, href) => {
    renderBlock({ phone })
    expect(
      screen.getByRole('link', { name: `Call us: ${phone}` })
    ).toHaveAttribute('href', href)
  })

  it.each(["+49 DEMO · please don't call", 'Ask in store'])(
    'shows %s without a call link, having nothing to dial',
    (phone) => {
      renderBlock({ phone })
      expect(screen.getByText(phone)).toBeVisible()
      expect(screen.queryByRole('link')).not.toBeInTheDocument()
    }
  )

  it('names the phone link with the number in the active language', () => {
    renderBlock({ phone: '+49 30 23125 456' }, 'de')
    expect(
      screen.getByRole('link', { name: 'Rufen Sie uns an: +49 30 23125 456' })
    ).toHaveAttribute('href', 'tel:+493023125456')
  })

  it.each([
    ['en', '/support'],
    ['de', '/de/support'],
  ] as const)(
    'links the contact page in the same tab, in %s at %s',
    (locale, href) => {
      renderBlock({ contactUs: { label: 'Contact', url: '/support' } }, locale)
      const link = screen.getByRole('link', { name: 'Contact' })
      expect(link).toHaveAttribute('href', href)
      expect(link).not.toHaveAttribute('target')
    }
  )

  it('opens an external contact link in a new tab only when the CMS asks for one', () => {
    renderBlock(
      {
        contactUs: {
          label: 'Contact',
          url: 'https://help.example.com',
          target: '_blank',
        },
      },
      'de'
    )
    const link = screen.getByRole('link', { name: 'Contact' })
    expect(link).toHaveAttribute('href', 'https://help.example.com')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('opens an external contact link without a target in the same tab', () => {
    renderBlock(
      { contactUs: { label: 'Contact', url: 'https://help.example.com' } },
      'de'
    )
    const link = screen.getByRole('link', { name: 'Contact' })
    expect(link).toHaveAttribute('href', 'https://help.example.com')
    expect(link).not.toHaveAttribute('target')
  })
})
