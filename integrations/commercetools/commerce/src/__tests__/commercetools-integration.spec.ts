import { it } from 'node:test'
import assert from 'node:assert/strict'
import { classifyCommercetoolsError } from '@integrations/commercetools-core'
import { integration } from '..'

it('reads its platform failures with the commercetools classifier', () => {
  assert.equal(integration.classifyError, classifyCommercetoolsError)
})
