/**
 * A listing link with a repeated query value: the storefront ignores the value, renders the
 * category and asks the BFF for it without the refinement.
 */

import { test, expect } from '../../fixtures'
import {
  resetRequests,
  revalidateBffCache,
  waitForBffRequest,
} from '../../helpers'
import { PROBE_LISTING, listedProducts } from '../../helpers/listing'

test.beforeAll(revalidateBffCache)

test.beforeEach(async () => {
  await resetRequests()
})

test(
  'a category page with saleOnly given twice answers 200 and lists its products',
  { tag: '@unverified' },
  async ({ page }) => {
    const response = await page.goto(
      `${PROBE_LISTING.path}?saleOnly=true&saleOnly=true`
    )

    expect(response?.status()).toBe(200)
    await expect(listedProducts(page)).toHaveCount(PROBE_LISTING.productCount)
    const [call] = await waitForBffRequest(page, PROBE_LISTING.bffPath)
    expect(new URLSearchParams(call.query).has('saleOnly')).toBe(false)
  }
)
