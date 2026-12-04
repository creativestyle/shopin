import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { MainNavigationResponse } from '@core/contracts/navigation/main-navigation'
import { discoverFixture } from './support/contract-fixture'

const navigation: MainNavigationResponse = {
  items: [
    {
      text: 'Empty',
      href: '/c/empty',
      children: [{ text: 'Shirts', href: '/c/shirts' }],
    },
    { text: 'Shoes', href: '/c/shoes' },
  ],
}

/** The first product slug each category lists; a category left out lists none */
const listing =
  (products: Record<string, string>) => async (collectionSlug: string) =>
    products[collectionSlug]

describe('discoverFixture', () => {
  it('takes the first category that lists a product, skipping one with none', async () => {
    const fixture = await discoverFixture(
      navigation,
      listing({ shirts: 'shirt-1', shoes: 'shoe-1' })
    )

    assert.deepEqual(fixture, {
      collectionSlug: 'shirts',
      productSlug: 'shirt-1',
    })
  })

  it('fails naming the missing category when the project has none', async () => {
    await assert.rejects(discoverFixture({ items: [] }, listing({})), {
      message:
        'The commercetools project has no category: recording needs one that lists a product',
    })
  })

  it('fails naming the missing product when no category lists one', async () => {
    await assert.rejects(discoverFixture(navigation, listing({})), {
      message:
        'No category of the commercetools project lists a product: recording needs one',
    })
  })
})
