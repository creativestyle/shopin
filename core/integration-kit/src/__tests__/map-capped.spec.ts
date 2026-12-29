import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mapCapped } from '../map-capped'

const settle = () => new Promise((resolve) => setImmediate(resolve))

/** Runs that stay in flight until let go, and the most there were at once */
function heldRuns() {
  const waiting: (() => void)[] = []
  const started: number[] = []
  let inFlight = 0
  let most = 0
  return {
    started,
    most: () => most,
    run: async (item: number) => {
      started.push(item)
      most = Math.max(most, ++inFlight)
      await new Promise<void>((resolve) => waiting.push(resolve))
      inFlight--
      return item * 10
    },
    /** Lets the newest run go first, until none is left */
    finish: async () => {
      await settle()
      while (waiting.length > 0) {
        waiting.pop()!()
        await settle()
      }
    },
  }
}

const upTo = (length: number) => Array.from({ length }, (_, i) => i)

describe('mapCapped', () => {
  it('has the cap in flight for a longer list, never more, and answers in the order of the list', async () => {
    const runs = heldRuns()

    const all = mapCapped(upTo(10), 3, runs.run)
    await runs.finish()

    assert.deepEqual(
      await all,
      upTo(10).map((item) => item * 10)
    )
    assert.equal(runs.most(), 3)
  })

  it('runs a list shorter than the cap all at once', async () => {
    const runs = heldRuns()

    const all = mapCapped(upTo(2), 3, runs.run)
    await runs.finish()

    assert.deepEqual(await all, [0, 10])
    assert.equal(runs.most(), 2)
  })

  it('rejects with the first failure and starts nothing new after it', async () => {
    const failure = new Error('refused')
    const runs = heldRuns()

    const all = mapCapped(upTo(10), 2, (item) =>
      item === 0 ? Promise.reject(failure) : runs.run(item)
    )

    await assert.rejects(all, failure)
    await runs.finish()
    assert.deepEqual(runs.started, [1])
  })

  it('answers an empty list without a run', async () => {
    const runs = heldRuns()

    assert.deepEqual(await mapCapped([], 3, runs.run), [])
    assert.deepEqual(runs.started, [])
  })

  it('refuses a cap that would run nothing', async () => {
    await assert.rejects(mapCapped([1], 0, heldRuns().run), RangeError)
  })
})
