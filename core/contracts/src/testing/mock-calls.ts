import { mock } from 'node:test'
import { isDeepStrictEqual } from 'node:util'

/** A node:test mock function, as far as its calls go */
interface MockFn {
  mock: { calls: readonly { arguments: readonly unknown[] }[] }
}

/**
 * Whether some call of `fn` had exactly these arguments (deep equality). A function in `expected` checks the argument
 * at its place instead, e.g. `(m) => typeof m === 'string' && m.includes('401')`; to expect a function itself, pass
 * `(f) => f === theFunction`.
 */
export function calledWith(fn: MockFn, ...expected: unknown[]): boolean {
  return fn.mock.calls.some(
    ({ arguments: args }) =>
      args.length === expected.length &&
      expected.every((want, i) =>
        typeof want === 'function'
          ? (want as (arg: unknown) => unknown)(args[i]) === true
          : isDeepStrictEqual(args[i], want)
      )
  )
}

export type Outcome = { resolve: unknown } | { reject: unknown }

/**
 * An async mock function that settles as told: one outcome settles every call; several settle one call each, in
 * order, and calls after them resolve to undefined.
 */
export function outcomes(...results: Outcome[]) {
  const once = results.length > 1
  return mock.fn(async (): Promise<unknown> => {
    const result = once ? results.shift() : results[0]
    if (result && 'reject' in result) {
      throw result.reject
    }
    return result?.resolve
  })
}
