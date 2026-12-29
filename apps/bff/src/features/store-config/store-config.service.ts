import { Inject, Injectable, Scope } from '@nestjs/common'
import { getLocale } from '@config/constants'
import { LANGUAGE_TOKEN } from '@core/i18n'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import type { StoreConfigResponse } from '@core/contracts/store-config/store-config'
import type {
  ReturnPolicyResponse,
  ReturnsSettings,
} from '@core/contracts/order/return'
import { DataSourceFactory } from '../../data-source/data-source.factory'
import { RETURNS_SETTINGS } from '../../shop/returns-settings'
import { SIGN_IN } from '../../shop/sign-in'
import { returnCost } from '../order/return-rule'

@Injectable({ scope: Scope.REQUEST })
export class StoreConfigService {
  constructor(
    private readonly dataSourceFactory: DataSourceFactory,
    @Inject(LANGUAGE_TOKEN) private readonly languageProvider: LanguageProvider,
    @Inject(RETURNS_SETTINGS)
    private readonly returnsSettings: ReturnsSettings | undefined,
    @Inject(SIGN_IN) private readonly signIn: boolean
  ) {}

  async getStoreConfig(): Promise<StoreConfigResponse> {
    const { storeConfigService } = this.dataSourceFactory.getServices()
    return {
      ...(await storeConfigService.getStoreConfig()),
      returns: this.returnPolicy(),
      signIn: this.signIn,
      socialProviders: this.signIn
        ? [
            ...(this.dataSourceFactory.getAuthServices().socialSignInService
              ?.providers ?? []),
          ]
        : [],
    }
  }

  /** The terms the product page promises, from the settings the return flow checks against. */
  private returnPolicy(): ReturnPolicyResponse | null {
    const settings = this.returnsSettings
    const { currency } = getLocale(this.languageProvider.getCurrentLanguage())
    const cost = settings && returnCost(settings, currency)
    return settings && cost ? { windowDays: settings.windowDays, cost } : null
  }
}
