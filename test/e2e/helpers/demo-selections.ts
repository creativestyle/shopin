/**
 * The two selections the variant specs switch between on the demo config, as the integrations cookie and the
 * x-integrations header carry them: the config's defaults, and each category's second integration (the demo config
 * pairs them: commercetools commerce with commercetools' own sign-in).
 */
// The config alone: loads none of the integrations
import { config } from '@config/shop/config'
import {
  CATEGORIES,
  encodeSelection,
  type Selection,
  type ShopConfig,
} from '@core/integration-kit'

const shop: ShopConfig = config

function pick(position: number): Selection {
  return Object.fromEntries(
    CATEGORIES.flatMap((category) => {
      const ids = [shop[category] ?? []]
        .flat()
        .map((choice) => (typeof choice === 'object' ? choice.use : choice))
      const id = ids[position] ?? ids[0]
      return id ? [[category, id]] : []
    })
  )
}

export const DEMO_DEFAULT = encodeSelection(pick(0))
export const DEMO_ALT = encodeSelection(pick(1))
