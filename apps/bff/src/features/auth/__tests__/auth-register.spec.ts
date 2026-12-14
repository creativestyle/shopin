import { AuthService } from '../auth.service'

const REQUEST = {
  email: 'a@example.com',
  password: 'secret123',
  firstName: 'Ada',
  lastName: 'Lovelace',
  acceptTerms: true,
}

function createService({
  success = true,
  guestTakenOver = true,
  platformSignIn = true,
}: {
  success?: boolean
  guestTakenOver?: boolean
  platformSignIn?: boolean
} = {}) {
  const tokenStorageService = { clearTokens: jest.fn() }
  const cartIdService = { deleteAllCartIds: jest.fn() }
  const dataSourceFactory = {
    getAuthServices: () => ({
      registerService: {
        register: async () => ({
          success,
          ...(guestTakenOver && { guestTakenOver: true }),
        }),
      },
      generateEmailTokenService: {
        generateEmailToken: async () => ({ emailToken: 'token' }),
      },
    }),
    isPlatformSignIn: () => platformSignIn,
  }
  const service = new AuthService(
    dataSourceFactory as never,
    tokenStorageService as never,
    cartIdService as never,
    {} as never,
    {} as never
  )
  return { service, tokenStorageService, cartIdService }
}

describe('AuthService.register', () => {
  it("drops the guest's session and carts after a platform's own sign-up took them over, and does not answer with it", async () => {
    const { service, tokenStorageService, cartIdService } = createService()

    await expect(service.register(REQUEST)).resolves.toEqual({
      success: true,
      emailToken: 'token',
    })
    expect(tokenStorageService.clearTokens).toHaveBeenCalled()
    expect(cartIdService.deleteAllCartIds).toHaveBeenCalled()
  })

  it.each([
    [
      'a sign-up that took nothing over (no live guest token)',
      { guestTakenOver: false },
    ],
    ['a sign-up that did not succeed', { success: false }],
    [
      'an outside sign-in, whose guest is adopted at sign-in',
      { platformSignIn: false },
    ],
  ])('keeps the session after %s', async (_, options) => {
    const { service, tokenStorageService, cartIdService } =
      createService(options)

    await service.register(REQUEST)

    expect(tokenStorageService.clearTokens).not.toHaveBeenCalled()
    expect(cartIdService.deleteAllCartIds).not.toHaveBeenCalled()
  })
})
