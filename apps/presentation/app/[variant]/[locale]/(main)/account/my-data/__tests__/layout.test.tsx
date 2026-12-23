import { render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import Layout from '../layout'
import PersonalDataPage, {
  generateMetadata as personalDataMetadata,
} from '../page'
import AddressesPage, {
  generateMetadata as addressesMetadata,
} from '../addresses/page'
import ChangePasswordPage, {
  generateMetadata as changePasswordMetadata,
} from '../change-password/page'

let mockSegment: string | null = null
jest.mock('next/navigation', () => ({
  useSelectedLayoutSegment: () => mockSegment,
}))

jest.mock('@/lib/request-context/route-context', () => ({
  initRouteContext: jest.fn(),
}))

jest.mock('next-intl/server', () => ({
  getTranslations: async (
    ns: string | { locale: string; namespace: string }
  ) =>
    typeof ns === 'string'
      ? (key: string) => `${ns}.${key}`
      : (key: string) => `${ns.locale}.${ns.namespace}.${key}`,
}))

jest.mock('@/lib/navigation', () => ({
  Link: ({
    href,
    children,
    ...props
  }: {
    href: string
    children: ReactNode
  }) => (
    <a
      href={href}
      {...props}
    >
      {children}
    </a>
  ),
}))

jest.mock('@/components/ui/breadcrumbs', () => ({
  Breadcrumbs: ({ crumbs }: { crumbs: { label: string; path: string }[] }) => (
    <nav aria-label='breadcrumbs'>
      <ol>
        {crumbs.map((crumb) => (
          <li key={crumb.path}>{crumb.label}</li>
        ))}
      </ol>
    </nav>
  ),
}))

jest.mock('@/features/account/account-wrapper', () => ({
  AccountWrapper: ({ children }: { children: ReactNode }) => children,
}))

jest.mock('@/features/customer/customer-data', () => ({
  CustomerData: () => null,
}))
jest.mock('@/features/customer/customer-change-email-form', () => ({
  ChangeEmailForm: () => null,
}))
jest.mock('@/features/customer/customer-addresses', () => ({
  CustomerAddresses: () => null,
}))
jest.mock('@/features/customer/customer-change-password-form', () => ({
  ChangePasswordForm: () => null,
}))

const NS = 'account.myAccount'
const params = Promise.resolve({ variant: '~d', locale: 'en' })

const SECTIONS = [
  {
    Page: PersonalDataPage,
    generateMetadata: personalDataMetadata,
    segment: null,
    labelKey: 'personalDataLabel',
    trail: ['overviewLabel', 'myDataLabel'],
  },
  {
    Page: AddressesPage,
    generateMetadata: addressesMetadata,
    segment: 'addresses',
    labelKey: 'addressesLabel',
    trail: ['overviewLabel', 'myDataLabel', 'addressesLabel'],
  },
  {
    Page: ChangePasswordPage,
    generateMetadata: changePasswordMetadata,
    segment: 'change-password',
    labelKey: 'changePasswordLabel',
    trail: ['overviewLabel', 'myDataLabel', 'changePasswordLabel'],
  },
]

const outline = () =>
  screen
    .getAllByRole('heading')
    .map((heading) => `${heading.tagName}: ${heading.textContent}`)

describe('My Data layout', () => {
  it.each(SECTIONS)(
    'starts the $labelKey section with one h2 under the h1, named like the current page of its navigation',
    async ({ Page, segment, labelKey }) => {
      mockSegment = segment
      render(await Layout({ params, children: await Page({ params }) }))

      expect(outline()).toEqual([
        `H1: ${NS}.myDataLabel`,
        `H2: ${NS}.${labelKey}`,
      ])
      const navigation = screen.getByRole('navigation', {
        name: `${NS}.myDataLabel`,
      })
      expect(
        within(navigation).getByRole('link', { current: 'page' })
      ).toHaveTextContent(`${NS}.${labelKey}`)
    }
  )

  it.each(SECTIONS)(
    'ends the breadcrumbs of the $labelKey section at the page it shows',
    async ({ Page, segment, trail }) => {
      mockSegment = segment
      render(await Layout({ params, children: await Page({ params }) }))

      const breadcrumbs = screen.getByRole('navigation', {
        name: 'breadcrumbs',
      })
      expect(
        within(breadcrumbs)
          .getAllByRole('listitem')
          .map((crumb) => crumb.textContent)
      ).toEqual(trail.map((key) => `${NS}.${key}`))
    }
  )

  it.each(SECTIONS)(
    'titles the $labelKey section after its label, in the page locale',
    async ({ generateMetadata, labelKey }) => {
      await expect(
        generateMetadata({
          params: Promise.resolve({ variant: '~d', locale: 'de' }),
        })
      ).resolves.toEqual({ title: `de.${NS}.${labelKey}` })
    }
  )
})
