import { Injectable, Inject, Logger, Scope } from '@nestjs/common'
import { LANGUAGE_TOKEN } from '@core/i18n'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import { markDegraded } from '@core/integration-kit'
import { ServerClientService } from '@integrations/commercetools-core'
import type { PlatformStoreConfig } from '@core/contracts/store-config/store-config'
import { CommercetoolsStores } from '../config/stores'

@Injectable({ scope: Scope.REQUEST })
export class StoreConfigService {
  private readonly logger = new Logger(StoreConfigService.name)

  constructor(
    private readonly serverClientService: ServerClientService,
    private readonly stores: CommercetoolsStores,
    @Inject(LANGUAGE_TOKEN) private readonly languageProvider: LanguageProvider
  ) {}

  async getStoreConfig(): Promise<PlatformStoreConfig> {
    const language = this.languageProvider.getCurrentLanguage()
    const ctStoreKey = this.stores.storeKey(language)

    // Neither throws: a store or project that cannot be read is logged and reads as no countries
    const [store, project] = await Promise.all([
      this.stores.getStore(language),
      this.serverClientService
        .getClient()
        .get()
        .execute()
        .catch((err: unknown) => {
          markDegraded()
          this.logger.warn(
            { err },
            'Failed to fetch commercetools project countries; returning empty list.'
          )
          return undefined
        }),
    ])

    const shippingCountries = store?.countries?.map((c) => c.code) ?? []
    if (store && shippingCountries.length === 0) {
      this.logger.warn(
        `commercetools Store "${ctStoreKey}" has no countries configured. ` +
          `Configure shipping destinations in Merchant Center → Stores → ${ctStoreKey} → Countries.`
      )
    }
    const projectCountries = project?.body.countries ?? []

    this.logger.debug(
      { ctStoreKey, language, shippingCountries, projectCountries },
      'Store resolved'
    )

    return { shippingCountries, projectCountries }
  }
}
