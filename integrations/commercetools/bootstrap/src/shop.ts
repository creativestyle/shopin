import type { Choice, ShopConfig } from '@core/integration-kit'
import { resolveStoreKeys } from '@integrations/commercetools-core'

const choices = (category: Choice | Choice[] | undefined) =>
  [category ?? []]
    .flat()
    .map((choice) =>
      typeof choice === 'string' ? { use: choice, options: {} } : choice
    )

/**
 * What the shop config asks of the project: the commercetools Stores (the BFF's own resolution, the same errors),
 * and whether customers can sign in outside commercetools: no auth, or any auth other than `commercetools` (the BFF's
 * `outsideSignIn` in apps/bff/src/shop/shop.ts decides by the auth descriptor's `requires`, which this tool cannot
 * import; for the shipped integrations both agree).
 */
export function readShop(
  shop: ShopConfig,
  storeKeysEnv: string | undefined
): { storeKeys: string[]; outsideSignIn: boolean } {
  const commerce = choices(shop.commerce).find(
    ({ use }) => use === 'commercetools'
  )
  if (!commerce) {
    throw new Error(
      `The shop config's commerce is not commercetools. Fix: npm run use commerce commercetools`
    )
  }
  const auth = choices(shop.auth)
  return {
    storeKeys: [
      ...new Set(
        Object.values(
          resolveStoreKeys(commerce.options.storeKeys, storeKeysEnv)
        )
      ),
    ],
    outsideSignIn:
      !auth.length || auth.some(({ use }) => use !== 'commercetools'),
  }
}
