import assert from 'node:assert/strict'
import { COMMERCE, type CaseContext } from './types'

/** Every service and method the BFF calls is there. */
export function shapeCases(ctx: CaseContext): void {
  const { port, add } = ctx
  add([], {
    name: 'commerce: every service and method the BFF calls is there',
    async run() {
      const p = (await port()) as unknown as Record<
        string,
        Record<string, unknown>
      >
      for (const [service, { methods }] of Object.entries(COMMERCE)) {
        assert.ok(p[service], `${service} is missing`)
        for (const m of methods) {
          assert.equal(
            typeof p[service]![m],
            'function',
            `${service}.${m} is missing`
          )
        }
      }
    },
  })
}
