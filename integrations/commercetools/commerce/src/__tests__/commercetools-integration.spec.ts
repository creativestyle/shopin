import { classifyCommercetoolsError } from '@integrations/commercetools-core'
import { integration } from '..'

it('reads its platform failures with the commercetools classifier', () => {
  expect(integration.classifyError).toBe(classifyCommercetoolsError)
})
