import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { FooterResponse } from '@core/contracts/content/layout'
import { Footer } from '../footer'
import { getFooterLayout } from '@/features/content/get-layout'
import { expectNoAxeViolations } from '@/test-utils/axe'

jest.mock('@/features/content/get-layout', () => ({
  getFooterLayout: jest.fn(),
}))
jest.mock('next-intl/server', () => ({
  getTranslations: async (ns: string) => (key: string) => `${ns}.${key}`,
}))
jest.mock('@/features/cookie-consent/use-consent', () => ({
  useConsent: () => ({ openPreferences: jest.fn() }),
}))
jest.mock('@/hooks/use-language-switcher', () => {
  const { getLocale } =
    jest.requireActual<typeof import('@config/constants')>('@config/constants')
  const english = getLocale('en-US')
  return {
    useLanguageSwitcher: (): ReturnType<
      typeof import('@/hooks/use-language-switcher').useLanguageSwitcher
    > => ({
      languages: [english],
      currentLanguage: english,
      isOpen: false,
      isPending: false,
      focusedIndex: -1,
      buttonRef: { current: null },
      listRef: { current: null },
      listboxId: 'languages',
      activeOptionId: undefined,
      toggle: jest.fn(),
      select: jest.fn(),
      onButtonKeyDown: jest.fn(),
      onListKeyDown: jest.fn(),
    }),
  }
})

const filledLayout: FooterResponse = {
  sections: [
    {
      title: 'Shop',
      links: [{ label: 'About us', url: '/about' }],
    },
  ],
  legalLinks: [{ label: 'Imprint', url: '/imprint' }],
  copyright: '© Shop',
  newsletter: {
    title: 'Join our newsletter',
    description: 'Get news',
    signUp: { label: 'Sign up', url: '/newsletter' },
  },
  customerService: {
    title: 'Customer service',
    phone: '+49 (0) 30 123456789',
    hours: 'Mon–Fri 9–17',
    contactUs: { label: 'Contact us', url: '/support' },
  },
  paymentMethods: { title: 'Payment', methods: ['Visa'] },
  country: { title: 'Country' },
}

async function renderFooter(layout: FooterResponse | null) {
  jest.mocked(getFooterLayout).mockResolvedValue(layout)
  return render(await Footer())
}

describe('Footer', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('passes isDraft to getFooterLayout', async () => {
    jest.mocked(getFooterLayout).mockResolvedValue(null)
    await Footer({ isDraft: true })
    expect(getFooterLayout).toHaveBeenCalledWith(true)
  })

  it.each([
    ['null', null],
    ['empty', { sections: [], legalLinks: [] }],
  ])(
    'renders only the translated copyright for a %s layout',
    async (_, layout) => {
      await renderFooter(layout)
      expect(screen.getByText('legalBar.copyright')).toBeInTheDocument()
      expect(screen.queryByRole('heading')).not.toBeInTheDocument()
      expect(screen.queryByRole('link')).not.toBeInTheDocument()
    }
  )

  it('renders every block from a filled layout', async () => {
    await renderFooter(filledLayout)
    for (const heading of [
      'Join our newsletter',
      'Shop',
      'Customer service',
      'Payment',
      'Country',
    ]) {
      expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument()
    }
    expect(screen.getByRole('link', { name: 'About us' })).toHaveAttribute(
      'href',
      '/about'
    )
    expect(screen.getByRole('link', { name: 'Contact us' })).toHaveAttribute(
      'href',
      '/support'
    )
    expect(screen.getByRole('link', { name: 'Sign up' })).toHaveAttribute(
      'href',
      '/newsletter'
    )
    expect(screen.getByRole('link', { name: 'Imprint' })).toBeInTheDocument()
    expect(screen.getByText('Mon–Fri 9–17')).toBeInTheDocument()
    expect(screen.getByText('Visa')).toBeInTheDocument()
    expect(screen.getByText('© Shop')).toBeInTheDocument()
    expect(screen.queryByText('legalBar.copyright')).not.toBeInTheDocument()
  })

  it('links the phone number with a dialable tel uri', async () => {
    await renderFooter(filledLayout)
    expect(screen.getByRole('link', { name: 'footer.callUs' })).toHaveAttribute(
      'href',
      'tel:+4930123456789'
    )
  })

  it('falls back to the translated country title', async () => {
    await renderFooter({ ...filledLayout, country: undefined })
    expect(
      screen.getByRole('heading', { name: 'languageSwitcher.footerTitle' })
    ).toBeInTheDocument()
  })

  it('renders customer service without a heading when it has no title', async () => {
    await renderFooter({
      ...filledLayout,
      customerService: { title: '', phone: '+49 30 123456789' },
    })
    expect(
      screen.queryByRole('heading', { name: 'Customer service' })
    ).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'footer.callUs' })).toHaveAttribute(
      'href',
      'tel:+4930123456789'
    )
  })

  it('has no accessibility violations with every section filled', async () => {
    const { container } = await renderFooter(filledLayout)

    // The check only covers what renders: the cookie-settings and language buttons must be in the footer.
    expect(
      screen.getByRole('button', { name: 'cookieConsent.footerLink' })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'languageSwitcher.current' })
    ).toBeInTheDocument()
    await expectNoAxeViolations(container)
  })

  it('links the newsletter sign-up to the destination the CMS gives it', async () => {
    await renderFooter({
      ...filledLayout,
      newsletter: {
        ...filledLayout.newsletter!,
        signUp: {
          label: 'Sign up',
          url: 'https://example.com/newsletter',
          target: '_blank',
          ariaLabel: 'Sign up for our newsletter',
        },
      },
    })

    const signUp = screen.getByRole('link', {
      name: 'Sign up for our newsletter',
    })
    expect(signUp).toHaveAttribute('href', 'https://example.com/newsletter')
    expect(signUp).toHaveAttribute('target', '_blank')
    expect(signUp).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('reaches the newsletter sign-up first by keyboard, then the footer links', async () => {
    await renderFooter(filledLayout)

    await userEvent.tab()
    expect(screen.getByRole('link', { name: 'Sign up' })).toHaveFocus()
    await userEvent.tab()
    expect(screen.getByRole('link', { name: 'About us' })).toHaveFocus()
  })

  it.each([
    ['no sign-up', undefined],
    ['no url', { label: 'Sign up' }],
    ['an empty url', { label: 'Sign up', url: '' }],
    ['a blank url', { label: 'Sign up', url: '  ' }],
    ['a "#" url', { label: 'Sign up', url: '#' }],
    ['no label', { label: '', url: '/newsletter' }],
  ])('leaves out the newsletter sign-up with %s', async (_, signUp) => {
    await renderFooter({
      ...filledLayout,
      newsletter: {
        title: 'Join our newsletter',
        description: 'Get news',
        signUp,
      },
    })

    const newsletter = screen.getByRole('heading', {
      name: 'Join our newsletter',
    }).parentElement!
    expect(within(newsletter).queryByRole('link')).not.toBeInTheDocument()
    expect(within(newsletter).queryByRole('button')).not.toBeInTheDocument()
  })

  it('shows the translated copyright when the CMS footer has none', async () => {
    await renderFooter({ ...filledLayout, copyright: undefined })

    expect(screen.getByText('legalBar.copyright')).toBeInTheDocument()
  })
})
