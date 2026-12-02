import { INTEGRATIONS_COOKIE, INTEGRATIONS_HEADER } from '@config/constants'
import { demo } from '@/lib/demo.generated'

export type VariantDimension = {
  name: string
  cookie: string
  header: string
  allowed: readonly string[]
  defaultValue: string
}

/** The one variant of a shop: no visitor can choose integrations. */
export const SHOP_VARIANT = 'shop'

export const VARIANT_DIMENSIONS: readonly VariantDimension[] = [
  {
    name: 'integrations',
    cookie: INTEGRATIONS_COOKIE,
    header: INTEGRATIONS_HEADER,
    // The demo: every selection that can work, as setup wrote them; a shop: one fixed value
    allowed: demo ? demo.selections : [SHOP_VARIANT],
    defaultValue: demo ? demo.defaultSelection : SHOP_VARIANT,
  },
]
