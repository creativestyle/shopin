import { Injectable, Inject, ConflictException, Optional } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { PinoLogger } from 'nestjs-pino'
import { ACCESS_TOKEN_TOKEN } from '@config/constants'
import type { Cart, CustomerDraft } from '@commercetools/platform-sdk'
import { COMMERCETOOLS_AUTH_CLIENT } from '../client/client.module'
import type { Client } from '@integrations/commercetools-core'
import {
  createTokenClient,
  isDuplicateEmailError,
} from '@integrations/commercetools-core'
import type {
  RegisterRequest,
  RegisterResponse,
} from '@core/contracts/auth/register'
import type { TokenProvider } from '@core/contracts/core/request-providers'
import { createCustomerScope } from '../scopes'
import { OAuthTokenService } from './oauth-token.service'

const channel = ({ id }: { id: string }) => ({ typeId: 'channel' as const, id })

/** A guest cart's own lines (not gifts a discount adds) as drafts, with the channels a store prices them by. */
const lineDrafts = (cart: Cart) =>
  cart.lineItems
    .filter(({ lineItemMode }) => lineItemMode !== 'GiftLineItem')
    .map(
      ({
        productId,
        variant,
        quantity,
        distributionChannel,
        supplyChannel,
      }) => ({
        productId,
        variantId: variant.id,
        quantity,
        ...(distributionChannel && {
          distributionChannel: channel(distributionChannel),
        }),
        ...(supplyChannel && { supplyChannel: channel(supplyChannel) }),
      })
    )

@Injectable()
export class CommercetoolsRegisterService {
  constructor(
    @Inject(COMMERCETOOLS_AUTH_CLIENT) private readonly client: Client,
    private readonly oauthTokenService: OAuthTokenService,
    private readonly configService: ConfigService,
    private readonly logger: PinoLogger,
    @Optional()
    @Inject(ACCESS_TOKEN_TOKEN)
    private readonly accessTokenProvider?: TokenProvider
  ) {
    this.logger.setContext(CommercetoolsRegisterService.name)
  }

  async register(registerRequest: RegisterRequest): Promise<RegisterResponse> {
    const customerDraft: CustomerDraft = {
      email: registerRequest.email,
      password: registerRequest.password,
      firstName: registerRequest.firstName,
      lastName: registerRequest.lastName,
      ...(registerRequest.salutation && {
        salutation: registerRequest.salutation,
      }),
      ...(registerRequest.dateOfBirth && {
        dateOfBirth: registerRequest.dateOfBirth,
      }),
    }

    try {
      await this.client.customers().post({ body: customerDraft }).execute()
    } catch (error: unknown) {
      if (isDuplicateEmailError(error)) {
        throw new ConflictException('Email is already in use')
      }
      throw error
    }
    await this.copyGuestCarts(registerRequest)
    return { success: true }
  }

  /**
   * The new account gets a copy of each of the guest's carts, made with its own token, for its first sign-in on any
   * device; the guest keeps theirs, merged into the copy at a sign-in on this device. Each copy stands or fails on its
   * own, and one that fails is logged: the sign-up stands.
   */
  private async copyGuestCarts({ email, password }: RegisterRequest) {
    const guestToken = await this.getGuestToken()
    if (!guestToken) {
      return
    }
    let carts: Cart[]
    let customer: ReturnType<CommercetoolsRegisterService['tokenClient']>
    try {
      const { body } = await this.tokenClient(guestToken)
        .me()
        .carts()
        .get({
          queryArgs: {
            where: ['cartState="Active"', 'customerId is not defined'],
          },
        })
        .execute()
      carts = body.results.filter((cart) => lineDrafts(cart).length > 0)
      if (carts.length === 0) {
        return
      }
      const projectKey = this.oauthTokenService.getProjectKey()
      const { accessToken } = await this.oauthTokenService.requestToken({
        grantType: 'password',
        endpoint: `oauth/${projectKey}/customers/token`,
        formData: {
          username: email,
          password,
          scope: createCustomerScope(projectKey),
        },
      })
      customer = this.tokenClient(accessToken)
    } catch (error) {
      this.logger.warn(
        { err: error },
        "The new account did not get a copy of the guest's carts; they join at the first sign-in on this device"
      )
      return
    }
    for (const cart of carts) {
      const me = cart.store
        ? customer
            .inStoreKeyWithStoreKeyValue({ storeKey: cart.store.key })
            .me()
        : customer.me()
      try {
        await me
          .carts()
          .post({
            body: {
              currency: cart.totalPrice.currencyCode,
              country: cart.country,
              inventoryMode: cart.inventoryMode,
              // the copy can split as the guest's cart could: the mode is set at creation only
              shippingMode: cart.shippingMode,
              lineItems: lineDrafts(cart),
            },
          })
          .execute()
      } catch (error) {
        this.logger.warn(
          { err: error, cartId: cart.id },
          'The new account did not get a copy of this guest cart; it joins at the first sign-in on this device'
        )
      }
    }
  }

  /** The session's token while it is a guest's: a signed-in customer's cart is not copied to another account. */
  private async getGuestToken(): Promise<string | undefined> {
    if (
      !this.accessTokenProvider ||
      (await this.accessTokenProvider.getAuthStatus()) === true
    ) {
      return undefined
    }
    return this.accessTokenProvider.getAccessToken()
  }

  private tokenClient(accessToken: string) {
    return createTokenClient({
      accessToken,
      apiUrl: this.configService.getOrThrow<string>('COMMERCETOOLS_API_URL'),
      projectKey: this.oauthTokenService.getProjectKey(),
    })
  }
}
