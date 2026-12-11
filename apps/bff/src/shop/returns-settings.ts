import type { ReturnsSettings } from '@core/contracts/order/return'
import { SHOP_INTEGRATIONS } from './shop'

/** Injection token: the shop config's returns settings while returns are on, else undefined. */
export const RETURNS_SETTINGS = 'RETURNS_SETTINGS'

export const returnsSettingsProvider = {
  provide: RETURNS_SETTINGS,
  // Read when the module starts, not on import
  useFactory: (): ReturnsSettings | undefined => {
    const { returns } = SHOP_INTEGRATIONS.shop
    return returns?.enabled ? returns : undefined
  },
}
