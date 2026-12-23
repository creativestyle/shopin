import { Logger } from '@nestjs/common'
import { AuthService } from '../auth.service'

const SIGN_IN = {
  customerId: 'c1',
  session: { id: 's1', startedAt: 1, expiresAt: 2 },
}

function setup({ platformSignIn = false, reset = {} } = {}) {
  const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation()
  const logout = jest.fn()
  const resetPassword = jest.fn(async () => ({ success: true, ...reset }))
  const links = {
    endSessions: jest.fn(),
    findByExternalId: jest.fn(async () => ({ id: 'c1' })),
  }
  const cleared = {
    clearAllTokens: jest.fn(),
    deleteCartIdsOfAllDataSources: jest.fn(),
    deleteAllWishlistIds: jest.fn(),
  }
  const service = new AuthService(
    {
      isAvailable: () => true,
      isPlatformSignIn: () => platformSignIn,
      getAuthServices: () => ({
        logoutService: { logout },
        resetPasswordService: { resetPassword },
      }),
      getServices: () => ({ customerLinkService: links }),
    } as never,
    {
      ...cleared,
      getTokens: async () => ({ accessToken: 'tok-a', refreshToken: 'tok-r' }),
      getSignIn: async () => SIGN_IN,
    } as never,
    cleared as never,
    cleared as never,
    {} as never
  )
  return { service, warn, logout, links, cleared }
}

afterEach(() => jest.restoreAllMocks())

describe('AuthService.logout: a step that fails', () => {
  it.each(['revocation', 'list'])(
    'of the %s is logged once without a token, and everything is still cleared',
    async (step) => {
      const { service, warn, logout, links, cleared } = setup()
      const error = new Error('503 Token revocation failed')
      ;(step === 'list' ? links.endSessions : logout).mockRejectedValue(error)

      await expect(service.logout()).resolves.toBeUndefined()

      // both steps ran
      expect(logout).toHaveBeenCalledTimes(1)
      expect(links.endSessions).toHaveBeenCalledWith('c1', SIGN_IN.session)
      for (const clear of Object.values(cleared)) {
        expect(clear).toHaveBeenCalledTimes(1)
      }
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn).toHaveBeenCalledWith(
        { err: error },
        expect.stringContaining('at sign-out failed')
      )
      expect(JSON.stringify(warn.mock.calls)).not.toMatch(/tok-[ar]/)
    }
  )

  it("leaves the list alone for the platform's own sign-in", async () => {
    const { service, links } = setup({ platformSignIn: true })
    await service.logout()
    expect(links.endSessions).not.toHaveBeenCalled()
  })
})

describe('AuthService.resetPassword', () => {
  const request = { tokenValue: 't', newPassword: 'newpass123' }
  const reset = { externalId: 'outside|ada' }

  it('ends every session of the person an outside sign-in names, and never answers who that is', async () => {
    const { service, links } = setup({ reset })

    await expect(service.resetPassword(request)).resolves.toEqual({
      success: true,
    })
    expect(links.findByExternalId).toHaveBeenCalledWith('outside|ada')
    expect(links.endSessions.mock.calls).toEqual([['c1']])
  })

  it('stays a success when ending them fails, which is logged', async () => {
    const { service, links, warn } = setup({ reset })
    links.endSessions.mockRejectedValue(new Error('down'))

    await expect(service.resetPassword(request)).resolves.toEqual({
      success: true,
    })
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['a refused reset', { reset: { ...reset, success: false } }],
    ["the platform's own sign-in", { reset, platformSignIn: true }],
  ])('ends none for %s', async (_, options) => {
    const { service, links } = setup(options)
    await service.resetPassword(request)
    expect(links.endSessions).not.toHaveBeenCalled()
  })
})
