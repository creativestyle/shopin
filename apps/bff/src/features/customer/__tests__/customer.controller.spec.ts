import { HttpException, HttpStatus, Logger } from '@nestjs/common'
import {
  EMAIL_IN_USE_CODE,
  EMAIL_UNCHANGED_CODE,
  INVALID_CURRENT_PASSWORD_CODE,
} from '@core/contracts/customer/customer'
import { GUARDS_METADATA } from '@nestjs/common/constants'
import { CsrfGuard } from '../../csrf/csrf.guard'
import type { Request } from 'express'
import { CustomerController } from '../customer.controller'

const REQUEST = { currentPassword: 'old-password', newPassword: 'newpass123' }

/** What any integration throws for a customer failure: an HttpException carrying the contract's code. */
function contractError(status: HttpStatus, code: string): HttpException {
  return new HttpException({ statusCode: status, code }, status)
}

const TOKENS = { accessToken: 'access-1', refreshToken: 'refresh-1' }

function createController(
  changeCustomerPassword: jest.Mock,
  changeCustomerEmail: jest.Mock = jest.fn(),
  revokeSession: jest.Mock = jest.fn().mockResolvedValue(undefined)
) {
  const authLogger = { log: jest.fn() }
  const tokenStorageService = {
    clearAllTokens: jest.fn(),
    getTokens: jest.fn().mockResolvedValue(TOKENS),
  }
  const cartIdService = { deleteCartIdsOfAllDataSources: jest.fn() }
  const wishlistIdService = { deleteAllWishlistIds: jest.fn() }
  const controller = new CustomerController(
    { changeCustomerPassword, changeCustomerEmail, revokeSession } as never,
    {} as never,
    tokenStorageService as never,
    cartIdService as never,
    wishlistIdService as never,
    authLogger as never
  )
  return {
    controller,
    authLogger,
    tokenStorageService,
    cartIdService,
    wishlistIdService,
    revokeSession,
  }
}

const req = { headers: {} } as Request

describe('CustomerController.changeCustomerPassword', () => {
  afterEach(() => jest.restoreAllMocks())

  it('logs success and ends the session of every data source, as sign-out does', async () => {
    const {
      controller,
      authLogger,
      tokenStorageService,
      cartIdService,
      wishlistIdService,
      revokeSession,
    } = createController(jest.fn().mockResolvedValue(undefined))

    await controller.changeCustomerPassword(req, REQUEST)

    expect(authLogger.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'password_change', outcome: 'success' })
    )
    expect(revokeSession).toHaveBeenCalledWith(TOKENS)
    expect(revokeSession.mock.invocationCallOrder[0]).toBeLessThan(
      tokenStorageService.clearAllTokens.mock.invocationCallOrder[0]!
    )
    expect(tokenStorageService.clearAllTokens).toHaveBeenCalled()
    expect(cartIdService.deleteCartIdsOfAllDataSources).toHaveBeenCalled()
    expect(wishlistIdService.deleteAllWishlistIds).toHaveBeenCalled()
  })

  it('still succeeds when clearing the old session fails', async () => {
    const { controller, authLogger, cartIdService } = createController(
      jest.fn().mockResolvedValue(undefined)
    )
    cartIdService.deleteCartIdsOfAllDataSources.mockRejectedValue(
      new Error('cookie write failed')
    )

    await expect(
      controller.changeCustomerPassword(req, REQUEST)
    ).resolves.toBeUndefined()

    expect(authLogger.log).toHaveBeenCalledTimes(1)
    expect(authLogger.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'password_change', outcome: 'success' })
    )
  })

  it('still succeeds and clears the session when revoking the old tokens fails', async () => {
    const revokeError = new Error('revoke failed for Jane Doe, +49 170 1234567')
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    const { controller, authLogger, tokenStorageService } = createController(
      jest.fn().mockResolvedValue(undefined),
      jest.fn(),
      jest.fn().mockRejectedValue(revokeError)
    )

    await expect(
      controller.changeCustomerPassword(req, REQUEST)
    ).resolves.toBeUndefined()

    expect(authLogger.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'password_change', outcome: 'success' })
    )
    expect(tokenStorageService.clearAllTokens).toHaveBeenCalled()
    expect(warn).toHaveBeenCalledWith(
      { err: revokeError },
      'Revoking the old session after a password change failed'
    )
  })

  it.each([
    [
      'a wrong current password',
      contractError(HttpStatus.BAD_REQUEST, INVALID_CURRENT_PASSWORD_CODE),
      'invalid_credentials',
    ],
    ['any other failure', new Error('boom'), 'error'],
  ])('logs %s with reason %s', async (_, error, reason) => {
    const {
      controller,
      authLogger,
      tokenStorageService,
      cartIdService,
      wishlistIdService,
      revokeSession,
    } = createController(jest.fn().mockRejectedValue(error))

    await expect(controller.changeCustomerPassword(req, REQUEST)).rejects.toBe(
      error
    )

    expect(authLogger.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'password_change',
        outcome: 'failure',
        reason,
      })
    )
    expect(revokeSession).not.toHaveBeenCalled()
    expect(tokenStorageService.clearAllTokens).not.toHaveBeenCalled()
    expect(cartIdService.deleteCartIdsOfAllDataSources).not.toHaveBeenCalled()
    expect(wishlistIdService.deleteAllWishlistIds).not.toHaveBeenCalled()
  })
})

describe('CustomerController.changeCustomerEmail', () => {
  const EMAIL_REQUEST = {
    email: 'new@example.com',
    currentPassword: 'secret123',
  }
  const customer = {
    id: 'c1',
    email: 'new@example.com',
    version: 8,
    isEmailVerified: false,
    customerGroupIds: [],
  }

  it('logs success without the email addresses and returns the token', async () => {
    const { controller, authLogger } = createController(
      jest.fn(),
      jest.fn().mockResolvedValue({ customer, emailToken: 'token-1' })
    )

    await expect(
      controller.changeCustomerEmail(req, EMAIL_REQUEST)
    ).resolves.toEqual({ customer, emailToken: 'token-1' })

    expect(authLogger.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'email_change',
        outcome: 'success',
        userId: 'c1',
      })
    )
    expect(JSON.stringify(authLogger.log.mock.calls)).not.toContain(
      'example.com'
    )
  })

  it.each([
    [
      'a wrong current password',
      contractError(HttpStatus.BAD_REQUEST, INVALID_CURRENT_PASSWORD_CODE),
      'invalid_credentials',
    ],
    [
      'a taken email',
      contractError(HttpStatus.CONFLICT, EMAIL_IN_USE_CODE),
      'user_exists',
    ],
    [
      'an unchanged email',
      contractError(HttpStatus.BAD_REQUEST, EMAIL_UNCHANGED_CODE),
      'validation_failed',
    ],
    ['any other failure', new Error('boom'), 'error'],
  ])('logs %s with reason %s', async (_, error, reason) => {
    const { controller, authLogger } = createController(
      jest.fn(),
      jest.fn().mockRejectedValue(error)
    )

    await expect(
      controller.changeCustomerEmail(req, EMAIL_REQUEST)
    ).rejects.toBe(error)

    expect(authLogger.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'email_change',
        outcome: 'failure',
        reason,
      })
    )
  })

  it('is protected by the CSRF guard and the secure rate limit', () => {
    const handler = CustomerController.prototype.changeCustomerEmail

    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toContain(CsrfGuard)
    expect(Reflect.getMetadata('THROTTLER:SKIPdefault', handler)).toBe(true)
    expect(Reflect.getMetadataKeys(handler)).toContain('THROTTLER:LIMITsecure')
  })
})

describe('CustomerController.updateAddress', () => {
  const ADDRESS = {
    id: 'address-a',
    firstName: 'Ada',
    lastName: 'Lovelace',
    email: 'ada@example.com',
    country: 'DE',
    streetName: 'Hauptstraße',
    postalCode: '10115',
    city: 'Berlin',
  }

  function createAddressController() {
    const updateAddress = jest
      .fn()
      .mockImplementation(async (request) => request)
    const controller = new CustomerController(
      { updateAddress } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never
    )
    return { controller, updateAddress }
  }

  it('updates the address named in the path', async () => {
    const { controller, updateAddress } = createAddressController()

    await controller.updateAddress('address-a', ADDRESS)

    expect(updateAddress).toHaveBeenCalledWith(ADDRESS)
  })

  it('refuses a body id other than the path id with 400', async () => {
    const { controller, updateAddress } = createAddressController()

    await expect(
      controller.updateAddress('address-a', { ...ADDRESS, id: 'address-b' })
    ).rejects.toMatchObject({ status: HttpStatus.BAD_REQUEST })
    expect(updateAddress).not.toHaveBeenCalled()
  })
})

describe('CustomerController.getCurrentCustomer', () => {
  const CUSTOMER = {
    id: 'c1',
    email: 'ada@example.com',
    customerGroupIds: ['members', 'staff'],
  }

  function createSession(authStatus: boolean | undefined) {
    const getAuthStatus = jest.fn().mockResolvedValue(authStatus)
    const getCurrentCustomer = jest.fn().mockResolvedValue(CUSTOMER)
    const controller = new CustomerController(
      { getCurrentCustomer } as never,
      { getAuthStatus } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never
    )
    return { controller, getAuthStatus, getCurrentCustomer }
  }

  it("answers a signed-in customer's groups, and nothing once signed out", async () => {
    const { controller, getAuthStatus, getCurrentCustomer } =
      createSession(true)
    await expect(controller.getCurrentCustomer()).resolves.toEqual(CUSTOMER)

    getAuthStatus.mockResolvedValue(undefined)

    await expect(controller.getCurrentCustomer()).resolves.toBeNull()
    expect(getCurrentCustomer).toHaveBeenCalledTimes(1)
  })

  it('answers null to a guest without asking the platform', async () => {
    const { controller, getCurrentCustomer } = createSession(false)

    await expect(controller.getCurrentCustomer()).resolves.toBeNull()
    expect(getCurrentCustomer).not.toHaveBeenCalled()
  })
})
