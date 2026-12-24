import { render, screen } from '@testing-library/react'
import { setDegradedMarker } from '@core/logger-config/request-record'
import { ContentPage } from '../content-page'
import { getContentPage } from '../get-content-page'

jest.mock('next-intl/server', () => ({
  getTranslations: jest.fn(
    async (namespace: string) => (key: string) => `${namespace}.${key}`
  ),
}))
jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: jest.fn() }),
}))
jest.mock('../get-content-page', () => ({ getContentPage: jest.fn() }))

describe('ContentPage with the CMS down', () => {
  const degraded = jest.fn()
  beforeEach(() => {
    degraded.mockClear()
    setDegradedMarker(degraded)
  })
  afterAll(() => setDegradedMarker(undefined))

  it('shows fallback content in place of the body, not an error', async () => {
    jest
      .mocked(getContentPage)
      .mockRejectedValue(
        Object.assign(new Error('cms unavailable'), { statusCode: 503 })
      )

    render(await ContentPage({ slug: 'home' }))

    expect(
      screen.getByRole('heading', { name: 'common.contentFallbackTitle' })
    ).toBeInTheDocument()
    expect(screen.getByText('common.contentFallbackText')).toBeInTheDocument()
    expect(screen.queryByText(/errors\./)).not.toBeInTheDocument()
    expect(degraded).toHaveBeenCalledTimes(1)
  })

  it('keeps the error for a draft, so an editor in the preview sees why it failed', async () => {
    jest
      .mocked(getContentPage)
      .mockRejectedValue(
        new Error('503 Service Unavailable (BFF GET /content/page/home)')
      )

    render(await ContentPage({ slug: 'home', isDraft: true }))

    expect(screen.getByText(/^common\.errors\./)).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'common.retry' })
    ).toBeInTheDocument()
    expect(
      screen.queryByText('common.contentFallbackTitle')
    ).not.toBeInTheDocument()
    expect(degraded).not.toHaveBeenCalled()
  })

  it('tells an editor a refused draft could not be loaded, not to check input', async () => {
    jest
      .mocked(getContentPage)
      .mockRejectedValue(
        new Error('400 Bad Request (BFF GET /content/page/home)')
      )

    render(await ContentPage({ slug: 'home', isDraft: true }))

    expect(screen.getByText('common.errors.loadFailed')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
