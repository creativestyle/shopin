/**
 * Category pages of the platform storefront, served by the recording mock BFF.
 */
import type { Page } from '@playwright/test'
import { tPattern } from '../journeys/support/i18n'

/** A probe category no other spec opens, so its BFF request is never cached; the mock BFF lists two products in it. */
export const PROBE_LISTING = {
  path: '/en/c/probe-listing-query',
  bffPath: '/productCollection/slug/probe-listing-query/page',
  productCount: 2,
}

/** The product tiles of the page's main content: one link per product, named by it. */
export const listedProducts = (page: Page) =>
  page.getByRole('main').getByRole('link', {
    name: tPattern('productCard.linkAriaLabel', {}, 'en-US'),
  })
