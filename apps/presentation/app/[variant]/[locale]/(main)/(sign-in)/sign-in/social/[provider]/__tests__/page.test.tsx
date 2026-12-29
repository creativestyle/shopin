import { render, screen } from '@testing-library/react'
import { SOCIAL_SIGN_IN_RETURN_PATH } from '@config/constants'
import Page, { generateMetadata } from '../page'

jest.mock('next-intl/server', () => ({
  getTranslations: jest.fn((ns: string | { namespace: string }) =>
    Promise.resolve(
      (key: string) => `${typeof ns === 'string' ? ns : ns.namespace}.${key}`
    )
  ),
}))
jest.mock('@/lib/request-context/route-context', () => ({
  initRouteContext: jest.fn(),
}))
jest.mock('@/features/auth/auth-social-sign-in-return', () => ({
  SocialSignInReturn: ({ provider }: { provider: string }) => (
    <p>completing {provider}</p>
  ),
}))

describe('Social sign-in return page', () => {
  it('is titled by its one heading and completes the sign-in of the provider in its path', async () => {
    render(
      await Page({
        params: Promise.resolve({
          variant: '~d',
          locale: 'en',
          provider: 'acme-id',
        }),
      })
    )

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'account.socialSignIn.title'
    )
    expect(screen.getByText('completing acme-id')).toBeInTheDocument()
  })

  it("is titled after its heading, and sends no referrer: the provider's one-time answer is in its URL", async () => {
    await expect(
      generateMetadata({
        params: Promise.resolve({ variant: '~d', locale: 'en' }),
      })
    ).resolves.toEqual({
      title: 'account.socialSignIn.title',
      referrer: 'no-referrer',
    })
  })

  it('sits where the BFF tells providers to return to', () => {
    expect(__dirname).toContain(
      `(sign-in)${SOCIAL_SIGN_IN_RETURN_PATH}/[provider]`
    )
  })
})
