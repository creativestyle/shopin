/**
 * `run` for every item, at most `limit` at once; answers in the order of `items`. Rejects with the first failure and
 * starts nothing new after it.
 */
export async function mapCapped<T, R>(
  items: readonly T[],
  limit: number,
  run: (item: T) => Promise<R>
): Promise<R[]> {
  if (!(limit >= 1)) {
    throw new RangeError(`mapCapped needs a limit of 1 or more, not ${limit}`)
  }
  const results: R[] = []
  // One iterator for all lanes: each takes the next item once it is done with its last
  const queue = items.entries()
  let failed = false
  const lane = async () => {
    for (const [i, item] of queue) {
      if (failed) {
        return
      }
      try {
        results[i] = await run(item)
      } catch (error) {
        failed = true
        throw error
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => lane())
  )
  return results
}
