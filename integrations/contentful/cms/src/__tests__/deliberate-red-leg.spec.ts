import assert from 'node:assert/strict'
import { it } from 'node:test'

// Throwaway: only the Integrations leg that installs this package runs it, so that one leg goes red (reverted next)
it('fails on purpose', () => {
  assert.fail('Deliberate red leg')
})
