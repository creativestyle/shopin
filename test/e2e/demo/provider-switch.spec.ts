/**
 * The demo's provider switcher on the demo config (npm run use demo): /setup lists the installed integrations,
 * switches a visitor at once, and switching back returns the visitor's cart. Runs in the `demo` project
 * (npm run e2e:demo), against the journey stack with the credentials of the root .env.
 */

import { expect, test } from '../journeys/support/fixtures'
import { bffApi, cartProductIds } from '../journeys/support/bff-api'
import {
  chooseIntegration,
  findProductUrl,
  openSetup,
  productPage,
  setupPage,
  visitorSelection,
} from '../journeys/support/pages'
import { DEMO_INTEGRATIONS } from '../journeys/support/test-data'

const TAGS = ['@desktop', '@priority-high', '@unverified']

test.describe('Demo provider switch', { tag: '@demo' }, () => {
  test(
    '/setup lists the installed integrations of each category by their declared name',
    { tag: TAGS },
    async ({ page }) => {
      await openSetup(page)

      for (const [category, names] of Object.entries(DEMO_INTEGRATIONS)) {
        for (const name of Object.values(names)) {
          await expect(setupPage.option(page, category, name)).toBeVisible()
        }
      }
    }
  )

  test(
    "on the defaults, the BFF serves each category with the demo config's first integration",
    { tag: TAGS },
    async ({ context }) => {
      const capabilities = await bffApi(context.request).get<{
        integrations: Record<string, string | null>
      }>('capabilities')

      // the committed config's defaults; it configures no search
      expect(capabilities.integrations).toEqual({
        commerce: 'mock',
        search: null,
        cms: 'mock',
        psp: 'mock',
        auth: 'mock',
      })
    }
  )

  test(
    'choosing commercetools commerce switches this visitor at once, with its own sign-in',
    { tag: TAGS },
    async ({ page, context }) => {
      await openSetup(page)

      await chooseIntegration(
        page,
        'commerce',
        DEMO_INTEGRATIONS.commerce.commercetools
      )

      // commercetools' own sign-in requires its commerce: it switched along, as the option said
      await expect(
        setupPage.option(page, 'auth', DEMO_INTEGRATIONS.auth.commercetools)
      ).toHaveAttribute('aria-pressed', 'true')
      const capabilities = await bffApi(
        context.request,
        await visitorSelection(context)
      ).get<{
        integrations: Record<string, string | null>
      }>('capabilities')
      expect(capabilities.integrations).toMatchObject({
        commerce: 'commercetools',
        auth: 'commercetools',
      })
    }
  )

  test(
    "switching to another commerce and back returns the visitor's cart",
    { tag: TAGS },
    async ({ page, context }) => {
      await page.goto(await findProductUrl(page))
      await productPage.addToBasket(page).click()
      const onDefaults = bffApi(context.request)
      await expect.poll(() => cartProductIds(onDefaults)).not.toEqual([])
      const cart = await cartProductIds(onDefaults)

      await openSetup(page)
      await chooseIntegration(
        page,
        'commerce',
        DEMO_INTEGRATIONS.commerce.commercetools
      )
      const onOther = bffApi(context.request, await visitorSelection(context))
      expect(await cartProductIds(onOther)).toEqual([])

      await chooseIntegration(page, 'commerce', DEMO_INTEGRATIONS.commerce.mock)
      const back = bffApi(context.request, await visitorSelection(context))
      expect(await cartProductIds(back)).toEqual(cart)
    }
  )
})
