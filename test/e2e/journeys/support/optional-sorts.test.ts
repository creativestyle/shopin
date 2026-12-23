/** The optional sorts the commercetools test data expects: as the run's shop config sets commercetools up. */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { OPTIONAL_SORT_OPTIONS } from '@config/constants'
import type { ShopConfig } from '@core/integration-kit'
import { commercetoolsOptionalSorts } from '../../stack/integration-choice'

const shop = (commerce: ShopConfig['commerce']): ShopConfig => ({
  demo: false,
  commerce,
})
const withDays = { use: 'commercetools', options: { bestSellingDays: 30 } }

test('best-selling with bestSellingDays, also among a demo’s choices', () => {
  assert.deepEqual(commercetoolsOptionalSorts(shop(withDays)), [
    OPTIONAL_SORT_OPTIONS.BEST_SELLING,
  ])
  assert.deepEqual(commercetoolsOptionalSorts(shop(['mock', withDays])), [
    OPTIONAL_SORT_OPTIONS.BEST_SELLING,
  ])
})

test('none without it', () => {
  assert.deepEqual(commercetoolsOptionalSorts(shop('commercetools')), [])
  assert.deepEqual(
    commercetoolsOptionalSorts(
      shop({ use: 'commercetools', options: { storeKeys: {} } })
    ),
    []
  )
})
