import { render, screen } from '@testing-library/react'
import enUS from '@core/i18n/en-US.json'
import NotFound from '../not-found'

// Reading the request's locale or the BFF here would make every cached page dynamic or bake in missing messages
jest.mock('next/headers', () => ({
  headers: () => {
    throw new Error('headers() read')
  },
}))
jest.mock('next-intl/server', () => ({
  getTranslations: () => {
    throw new Error('BFF translations read')
  },
}))
jest.mock('../root-fallback-shell', () => ({
  RootFallbackShell: ({
    lang,
    children,
  }: {
    lang: string
    children: React.ReactNode
  }) => <div lang={lang}>{children}</div>,
}))

describe('root NotFound', () => {
  it("shows the default locale's bundled messages", () => {
    const { container } = render(<NotFound />)
    expect(container.firstElementChild).toHaveAttribute('lang', 'en-US')
    expect(
      screen.getByRole('heading', { name: enUS.notFound.title })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: enUS.notFound.backHome })
    ).toHaveAttribute('href', '/')
  })
})
