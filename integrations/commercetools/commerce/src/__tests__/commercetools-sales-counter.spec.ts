import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { Logger } from '@nestjs/common'
import {
  COUNTED_ORDERS,
  RANKED,
  SalesCounter,
  SYNTHETIC_CHECKS,
  TOTALS,
  type Totals,
} from '../sales/sales-counter'
import {
  bestSellingDaysOf,
  resolveBestSellingDays,
} from '../config/best-selling'
import { fakeSalesProject, type FakeOrder } from './support/fake-sales-project'

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.parse('2026-12-23T12:00:00.000Z')
const DAYS = 30

/** An order placed `daysAgo`, with these units per product */
const order = (
  id: string,
  daysAgo: number,
  units: Record<string, number>,
  more: Partial<FakeOrder> = {}
): FakeOrder => ({
  id,
  createdAt: new Date(NOW - daysAgo * DAY).toISOString(),
  orderState: 'Open',
  lineItems: Object.entries(units).map(([productId, quantity]) => ({
    productId,
    quantity,
  })),
  ...more,
})

type Project = ReturnType<typeof fakeSalesProject>

/** A project holding `orders`, its counter, and a clock to move */
function counterOver(...orders: FakeOrder[]) {
  const project = fakeSalesProject()
  for (const placed of orders) {
    project.orders.set(placed.id, placed)
  }
  let now = NOW
  const counter = new SalesCounter(project.client, DAYS, () => now)
  return { project, counter, pass: (ms: number) => (now += ms) }
}

/** Another BFF instance's counter: nothing cached */
const fresh = (project: Project) =>
  new SalesCounter(project.client, DAYS, () => NOW)

/** A reconciliation that started an hour after NOW */
const later = (project: Project) =>
  new SalesCounter(project.client, DAYS, () => NOW + 60 * 60_000)

const unavailable = () =>
  Object.assign(new Error('ServiceUnavailable'), {
    statusCode: 503,
    body: { errors: [{ code: 'ServiceUnavailable' }] },
  })

/** Lets the reads a call started in the background finish */
async function settled() {
  for (let i = 0; i < 20; i++) {
    await new Promise((resolve) => setImmediate(resolve))
  }
}

describe('the sales counter', () => {
  it("adds an order's units once per order id, however often it is notified", async () => {
    const twoVariants = order('o-1', 1, { 'prod-a': 2, 'prod-b': 1 })
    twoVariants.lineItems.push({ productId: 'prod-a', quantity: 3 })
    const { project, counter } = counterOver(twoVariants)

    await counter.count('o-1')
    await counter.count('o-1')

    assert.deepEqual(await counter.bestSellers(), [
      { id: 'prod-a', units: 5 },
      { id: 'prod-b', units: 1 },
    ])
    assert.deepEqual([...project.objects(COUNTED_ORDERS).keys()], ['o-1'])
  })

  it('counts a notification delivered twice at the same time once, the second write retried', async () => {
    const { project, counter } = counterOver(order('o-1', 1, { 'prod-a': 2 }))
    project.conflictOnce.add('o-1')

    await Promise.all([counter.count('o-1'), counter.count('o-1')])

    assert.deepEqual(await counter.bestSellers(), [{ id: 'prod-a', units: 2 }])
  })

  it('adds nothing for an order placed before the period, a cancelled one, a synthetic check’s or one it does not know', async () => {
    const { project, counter } = counterOver(
      order('old', DAYS + 1, { 'prod-a': 1 }),
      order('cancelled', 1, { 'prod-a': 1 }, { orderState: 'Cancelled' }),
      order(
        'synthetic',
        1,
        { 'prod-a': 1 },
        { customerGroup: { typeId: 'customer-group', id: 'group-synthetic' } }
      ),
      order(
        'grouped',
        1,
        { 'prod-b': 1 },
        { customerGroup: { typeId: 'customer-group', id: 'group-b2b' } }
      ),
      order(
        'imported-old',
        1,
        { 'prod-a': 1 },
        { completedAt: new Date(NOW - (DAYS + 5) * DAY).toISOString() }
      )
    )
    project.groups.set(SYNTHETIC_CHECKS, { id: 'group-synthetic' })

    for (const id of [
      'old',
      'cancelled',
      'synthetic',
      'grouped',
      'imported-old',
      'unknown',
    ]) {
      await counter.count(id)
    }

    assert.deepEqual([...project.objects(COUNTED_ORDERS).keys()], ['grouped'])
    assert.deepEqual(await counter.bestSellers(), [{ id: 'prod-b', units: 1 }])
  })

  it('does not add a late notification of an order the reconciliation holds already', async () => {
    const { counter } = counterOver(order('o-1', 3, { 'prod-a': 2 }))
    await counter.reconcile()

    await counter.count('o-1')

    assert.deepEqual(await counter.bestSellers(), [{ id: 'prod-a', units: 2 }])
  })

  it('totals the same whatever order the notifications arrive in', async () => {
    const orders = [
      order('o-1', 2, { 'prod-a': 1 }),
      order('o-2', 1, { 'prod-a': 2, 'prod-b': 4 }),
    ]
    const first = counterOver(...orders)
    const second = counterOver(...orders)

    await first.counter.count('o-1')
    await first.counter.count('o-2')
    await second.counter.count('o-2')
    await second.counter.count('o-1')

    assert.deepEqual(
      await second.counter.bestSellers(),
      await first.counter.bestSellers()
    )
  })

  it('ranks equal units by product id, and ranks at most the best sellers a listing can look up', async () => {
    const many = Object.fromEntries(
      Array.from({ length: RANKED + 1 }, (_, i) => [
        `prod-${String(i).padStart(3, '0')}`,
        1,
      ])
    )
    const { counter } = counterOver(
      order('o-1', 1, { 'prod-z': 3, 'prod-m': 3 }),
      order('o-2', 1, many)
    )
    await counter.count('o-1')
    await counter.count('o-2')

    const ranked = await counter.bestSellers()

    assert.equal(ranked.length, RANKED)
    assert.deepEqual(
      ranked.slice(0, 4).map(({ id }) => id),
      ['prod-m', 'prod-z', 'prod-000', 'prod-001']
    )
  })

  it('keeps the ranking a minute, then answers with it while reading the counts again', async () => {
    const { project, counter, pass } = counterOver(
      order('o-1', 1, { 'prod-a': 1 })
    )
    assert.deepEqual(await counter.bestSellers(), [])
    await counter.count('o-1')

    assert.deepEqual(await counter.bestSellers(), [])
    assert.equal(project.calls.objectReads, 1)
    pass(60_000)
    assert.deepEqual(await counter.bestSellers(), [])
    await settled()
    assert.deepEqual(await counter.bestSellers(), [{ id: 'prod-a', units: 1 }])
    assert.equal(project.calls.objectReads, 2)
  })

  it('reads the first ranking once for requests that come at the same time', async () => {
    const { project, counter } = counterOver(order('o-1', 1, { 'prod-a': 1 }))
    await counter.count('o-1')

    const answers = await Promise.all(
      Array.from({ length: 20 }, () => counter.bestSellers())
    )

    assert.equal(project.calls.objectReads, 1)
    assert.ok(answers.every((ranked) => ranked.length === 1))
  })

  it('answers with the last ranking while the next is read, and keeps it while reads fail', async () => {
    const { project, counter, pass } = counterOver(
      order('o-1', 1, { 'prod-a': 1 }),
      order('o-2', 1, { 'prod-b': 5 })
    )
    await counter.count('o-1')
    const last = await counter.bestSellers()
    await counter.count('o-2')
    const warned = mock.method(Logger.prototype, 'warn', () => undefined)
    try {
      pass(60_000)
      project.failObjectReads(unavailable)
      assert.deepEqual(await counter.bestSellers(), last)
      await settled()
      assert.equal(warned.mock.callCount(), 1)

      // No read again until the back-off has passed
      const reads = project.calls.objectReads
      pass(10_000)
      assert.deepEqual(await counter.bestSellers(), last)
      assert.equal(project.calls.objectReads, reads)

      project.failObjectReads()
      pass(30_000)
      assert.deepEqual(await counter.bestSellers(), last)
      await settled()
      assert.deepEqual(await counter.bestSellers(), [
        { id: 'prod-b', units: 5 },
        { id: 'prod-a', units: 1 },
      ])
    } finally {
      warned.mock.restore()
    }
  })

  it('fails while it has no ranking yet and the read fails', async () => {
    const { project, counter } = counterOver()
    project.failObjectReads(unavailable)

    await assert.rejects(counter.bestSellers(), /ServiceUnavailable/)
  })
})

describe('the reconciliation', () => {
  it('totals the orders of the period, recounts what notifications missed, and drops the orders it now holds', async () => {
    const { project, counter } = counterOver(
      order('counted', 2, { 'prod-a': 1 }),
      order('missed', 3, { 'prod-b': 2 }),
      order('old', DAYS + 2, { 'prod-a': 7 }),
      order('cancelled', 2, { 'prod-a': 7 }, { orderState: 'Cancelled' }),
      order('just-now', 0, { 'prod-c': 1 })
    )
    await counter.count('counted')
    await counter.count('just-now')
    // An order counted once, deleted since
    project.objects(COUNTED_ORDERS).set('gone', {
      key: 'gone',
      value: { at: NOW - DAY, units: { 'prod-x': 9 } },
      version: 1,
    })

    assert.deepEqual(await counter.reconcile(), { orders: 2, products: 2 })

    const totals = project.objects(TOTALS.container).get(TOTALS.key)?.value
    assert.deepEqual(totals, {
      from: NOW - 5 * 60_000 - DAYS * DAY,
      to: NOW - 5 * 60_000,
      units: { 'prod-a': 1, 'prod-b': 2 },
    })
    // The last minutes' order stays with its message until the next run
    assert.deepEqual([...project.objects(COUNTED_ORDERS).keys()], ['just-now'])
    assert.deepEqual(await counter.bestSellers(), [
      { id: 'prod-b', units: 2 },
      { id: 'prod-a', units: 1 },
      { id: 'prod-c', units: 1 },
    ])
  })

  it("leaves a later run's totals alone, so no order drops out of the sort", async () => {
    const { project, counter } = counterOver(
      order('o-1', 1 / (24 * 60), { 'prod-a': 2 })
    )
    await counter.count('o-1')
    await later(project).reconcile()

    assert.equal(await counter.reconcile(), undefined)

    assert.equal(
      (project.objects(TOTALS.container).get(TOTALS.key)?.value as Totals).to,
      NOW + 55 * 60_000
    )
    assert.deepEqual(await fresh(project).bestSellers(), [
      { id: 'prod-a', units: 2 },
    ])
  })

  it('stops without deleting when another run writes its totals between its read and its write', async () => {
    const { project, counter } = counterOver(
      order('o-1', 1 / (24 * 60), { 'prod-a': 2 })
    )
    await counter.count('o-1')
    project.beforeWrite.set(TOTALS.key, () => later(project).reconcile())

    assert.equal(await counter.reconcile(), undefined)

    assert.equal(
      (project.objects(TOTALS.container).get(TOTALS.key)?.value as Totals).to,
      NOW + 55 * 60_000
    )
    assert.deepEqual(await fresh(project).bestSellers(), [
      { id: 'prod-a', units: 2 },
    ])
  })

  it('reads every order of the period, page by page', async () => {
    const orders = Array.from({ length: 501 }, (_, i) =>
      order(`o-${String(i).padStart(3, '0')}`, 1, { 'prod-a': 1 })
    )
    const { counter } = counterOver(...orders)

    assert.deepEqual(await counter.reconcile(), { orders: 501, products: 1 })
  })

  it('counts nothing from totals that ended before the period', async () => {
    const { project, counter } = counterOver()
    project.objects(TOTALS.container).set(TOTALS.key, {
      key: TOTALS.key,
      value: {
        from: NOW - 2 * DAYS * DAY,
        to: NOW - (DAYS + 1) * DAY,
        units: { 'prod-a': 5 },
      },
      version: 1,
    })

    assert.deepEqual(await counter.bestSellers(), [])
  })
})

describe('the bestSellingDays option', () => {
  it('is a whole number of days from 1 to 365, or left out', () => {
    assert.equal(resolveBestSellingDays(undefined), undefined)
    assert.equal(resolveBestSellingDays(30), 30)
    for (const value of [0, 366, 7.5, '30', null]) {
      assert.throws(() => resolveBestSellingDays(value), /bestSellingDays/)
    }
  })

  it("is read from the shop config's commercetools commerce, also among a demo's choices", () => {
    const commercetools = {
      use: 'commercetools',
      options: { bestSellingDays: 14 },
    }
    assert.equal(bestSellingDaysOf({ commerce: commercetools }), 14)
    assert.equal(bestSellingDaysOf({ commerce: ['mock', commercetools] }), 14)
    assert.equal(bestSellingDaysOf({ commerce: 'mock' }), undefined)
  })
})
