import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import Page from '../page'

jest.mock('@/lib/request-context/route-context', () => ({
  initRouteContext: jest.fn(),
}))

jest.mock('next-intl/server', () => ({
  getTranslations: async (ns: string) => (key: string) => `${ns}.${key}`,
}))

let returns: object | null = { windowDays: 14 }
jest.mock('@/features/store-config/get-store-config-server', () => ({
  getStoreConfig: async () => ({ returns }),
}))

jest.mock('@/components/ui/breadcrumbs', () => ({
  Breadcrumbs: ({ crumbs }: { crumbs: { label: string; path: string }[] }) => (
    <nav aria-label='breadcrumbs'>
      {crumbs.map((crumb) => (
        <a
          key={crumb.path}
          href={crumb.path}
        >
          {crumb.label}
        </a>
      ))}
    </nav>
  ),
}))

jest.mock('@/features/account/account-wrapper', () => ({
  AccountWrapper: ({
    activePage,
    children,
  }: {
    activePage: string
    children: ReactNode
  }) => <div data-active-page={activePage}>{children}</div>,
}))

jest.mock('@/features/order-history/order-history-list', () => ({
  OrderHistoryList: () => null,
}))

async function renderPage(query: Record<string, string>) {
  const { container } = render(
    await Page({
      params: Promise.resolve({ variant: '~d', locale: 'en' }),
      searchParams: Promise.resolve(query),
    })
  )
  return {
    activePage: container
      .querySelector('[data-active-page]')
      ?.getAttribute('data-active-page'),
    lastCrumb: screen.getAllByRole('link').at(-1),
  }
}

beforeEach(() => {
  returns = { windowDays: 14 }
})

describe('Orders page', () => {
  it('is named My Orders, in the heading, the breadcrumb and the navigation', async () => {
    const { activePage, lastCrumb } = await renderPage({})

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'account.myAccount.ordersLabel'
    )
    expect(lastCrumb).toHaveTextContent('account.myAccount.ordersLabel')
    expect(activePage).toBe('orders')
  })

  it('is named My Returns everywhere when the returns link opened it', async () => {
    const { activePage, lastCrumb } = await renderPage({ withReturns: 'true' })

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'account.myAccount.returnsLabel'
    )
    expect(lastCrumb).toHaveTextContent('account.myAccount.returnsLabel')
    expect(lastCrumb).toHaveAttribute(
      'href',
      '/account/orders?withReturns=true'
    )
    expect(activePage).toBe('returns')
  })

  it('stays My Orders while returns are off, whatever the link says', async () => {
    returns = null

    const { activePage } = await renderPage({ withReturns: 'true' })

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'account.myAccount.ordersLabel'
    )
    expect(activePage).toBe('orders')
  })
})
