import { Logger } from '@nestjs/common'
import type { Order } from '@commercetools/platform-sdk'
import {
  isConcurrentModificationError,
  type Client,
} from '@integrations/commercetools-core'
import { isNotFoundError } from '../helpers/is-not-found-error'

const DAY_MS = 24 * 60 * 60 * 1000
/** The reconciliation's totals: the units per product of the orders placed in [from, to) */
export const TOTALS = { container: 'shopin-units-sold', key: 'totals' } as const
/** One object per order counted since the totals, keyed by the order's id */
export const COUNTED_ORDERS = 'shopin-units-sold-orders'
/** The best sellers a listing ranks: Product Search takes at most 500 `exact` values a request */
export const RANKED = 400
/** The customer group of synthetic checks, whose orders no order consumer counts (README: Synthetic orders) */
export const SYNTHETIC_CHECKS = 'synthetic-checks'
const RANKING_TTL_MS = 60_000
/** No new read of the ranking is tried this long after a failed one */
const RETRY_AFTER_FAILURE_MS = 30_000
const GROUP_TTL_MS = 5 * 60_000
/** The reconciliation leaves the last minutes' orders to their messages: one may still be committing */
const SETTLE_MS = 5 * 60_000
const PAGE = 500
const DELETES_AT_ONCE = 20

export type Units = Record<string, number>
export interface Totals {
  from: number
  to: number
  units: Units
}
export interface CountedOrder {
  at: number
  units: Units
}
export interface BestSeller {
  id: string
  units: number
}

/** When the order was placed: an imported order's own date, else its creation */
const placedAt = (order: Order) =>
  Date.parse(order.completedAt ?? order.createdAt)

function unitsOf(order: Order): Units {
  const units: Units = {}
  for (const { productId, quantity } of order.lineItems) {
    units[productId] = (units[productId] ?? 0) + quantity
  }
  return units
}

function add(total: Map<string, number>, units: Units) {
  for (const [id, quantity] of Object.entries(units)) {
    total.set(id, (total.get(id) ?? 0) + quantity)
  }
}

/** The answer's body, or undefined for a 404: a missing custom object answers it with code InvalidSubject */
const unlessMissing = <T>(read: Promise<{ body: T }>) =>
  read.then(
    ({ body }) => body,
    (error: unknown) => {
      if (isNotFoundError(error)) {
        return undefined
      }
      throw error
    }
  )

/** Units sold per product in the last `days`, in custom objects: the totals, and an object per order counted since */
export class SalesCounter {
  private readonly logger = new Logger(SalesCounter.name)
  private ranking?: { bestSellers: BestSeller[]; builtAt: number }
  private failedAt?: number
  private refreshing?: Promise<BestSeller[]>
  private syntheticGroup?: { id: string | undefined; expires: number }

  constructor(
    private readonly client: Client,
    readonly days: number,
    private readonly now: () => number = Date.now
  ) {}

  /** Counts the order once, under its id; nothing for an unknown, earlier, cancelled or synthetic check's order */
  async count(orderId: string): Promise<void> {
    const order = await unlessMissing(
      this.client.orders().withId({ ID: orderId }).get().execute()
    )
    if (
      !order ||
      placedAt(order) < this.now() - this.days * DAY_MS ||
      !(await this.isSale(order))
    ) {
      return
    }
    const value: CountedOrder = { at: placedAt(order), units: unitsOf(order) }
    await this.write(COUNTED_ORDERS, order.id, value)
  }

  /** The period's best sellers, most units first (equal ones by id), at most RANKED; read again each minute */
  async bestSellers(): Promise<BestSeller[]> {
    const now = this.now()
    const { ranking, failedAt } = this
    if (
      ranking &&
      (now - ranking.builtAt < RANKING_TTL_MS ||
        (failedAt !== undefined && now - failedAt < RETRY_AFTER_FAILURE_MS))
    ) {
      return ranking.bestSellers
    }
    this.refreshing ??= this.rank(now)
      .then((bestSellers) => {
        this.ranking = { bestSellers, builtAt: now }
        this.failedAt = undefined
        return bestSellers
      })
      .catch((err: unknown) => {
        this.failedAt = this.now()
        if (!this.ranking) {
          throw err
        }
        this.logger.warn({ err }, 'Best sellers not read again: the last stay')
        return this.ranking.bestSellers
      })
      .finally(() => {
        this.refreshing = undefined
      })
    // The ranking at hand answers while the next is read
    return ranking?.bestSellers ?? this.refreshing
  }

  private async rank(now: number): Promise<BestSeller[]> {
    const start = now - this.days * DAY_MS
    const totals = await unlessMissing(
      this.client.customObjects().withContainerAndKey(TOTALS).get().execute()
    )
    // Totals that ended before the period count nothing in it
    const current =
      totals && (totals.value as Totals).to >= start
        ? (totals.value as Totals)
        : undefined
    const units = new Map(Object.entries(current?.units ?? {}))
    // An order the totals hold already is left out, however late its notification came
    for await (const counted of this.countedSince(current?.to ?? start)) {
      add(units, counted.units)
    }
    return [...units]
      .filter(([, sold]) => sold > 0)
      .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0))
      .slice(0, RANKED)
      .map(([id, sold]) => ({ id, units: sold }))
  }

  /** Totals the period's orders up to a few minutes ago; undefined when another run's totals got there first */
  async reconcile(): Promise<{ orders: number; products: number } | undefined> {
    const to = this.now() - SETTLE_MS
    const from = to - this.days * DAY_MS
    const stored = await unlessMissing(
      this.client.customObjects().withContainerAndKey(TOTALS).get().execute()
    )
    if (stored && (stored.value as Totals).to >= to) {
      return undefined
    }
    const units = new Map<string, number>()
    let orders = 0
    for await (const order of this.ordersCreatedSince(from)) {
      const at = placedAt(order)
      if (at >= from && at < to && (await this.isSale(order))) {
        add(units, unitsOf(order))
        orders++
      }
    }
    const value: Totals = { from, to, units: Object.fromEntries(units) }
    try {
      // At the version read, 0 to create: another run's totals written meanwhile answer 409
      await this.client
        .customObjects()
        .post({ body: { ...TOTALS, value, version: stored?.version ?? 0 } })
        .execute()
    } catch (error) {
      if (isConcurrentModificationError(error)) {
        return undefined
      }
      throw error
    }
    await this.deleteCountedBefore(to)
    this.ranking = undefined
    return { orders, products: units.size }
  }

  /** Not cancelled, and not a synthetic check's */
  private async isSale(order: Order): Promise<boolean> {
    return (
      order.orderState !== 'Cancelled' &&
      (!order.customerGroup ||
        order.customerGroup.id !== (await this.syntheticGroupId()))
    )
  }

  /** The id of the synthetic checks' customer group, read again after 5 minutes; undefined in a project without one */
  private async syntheticGroupId(): Promise<string | undefined> {
    const now = this.now()
    if (!this.syntheticGroup || this.syntheticGroup.expires <= now) {
      const group = await unlessMissing(
        this.client
          .customerGroups()
          .withKey({ key: SYNTHETIC_CHECKS })
          .get()
          .execute()
      )
      this.syntheticGroup = { id: group?.id, expires: now + GROUP_TTL_MS }
    }
    return this.syntheticGroup.id
  }

  /** Creates or replaces the object; a concurrent write of it answers 409 once, and the second try writes it */
  private async write(container: string, key: string, value: object) {
    const post = () =>
      this.client
        .customObjects()
        .post({ body: { container, key, value } })
        .execute()
    await post().catch((error: unknown) => {
      if (!isConcurrentModificationError(error)) {
        throw error
      }
      return post()
    })
  }

  private async *countedSince(since: number): AsyncGenerator<CountedOrder> {
    let last: string | undefined
    for (;;) {
      const { results } = (
        await this.client
          .customObjects()
          .withContainer({ container: COUNTED_ORDERS })
          .get({
            queryArgs: {
              where: [
                `value(at >= ${since})`,
                ...(last ? [`key > ${JSON.stringify(last)}`] : []),
              ],
              sort: 'key asc',
              limit: PAGE,
              withTotal: false,
            },
          })
          .execute()
      ).body
      for (const { value } of results) {
        yield value as CountedOrder
      }
      if (results.length < PAGE) {
        return
      }
      last = results.at(-1)!.key
    }
  }

  /** Every order created since `from`, by id: the query's offset stops at 10,000 */
  private async *ordersCreatedSince(from: number): AsyncGenerator<Order> {
    const since = JSON.stringify(new Date(from).toISOString())
    let last: string | undefined
    for (;;) {
      const { results } = (
        await this.client
          .orders()
          .get({
            queryArgs: {
              where: [
                `createdAt >= ${since}`,
                ...(last ? [`id > ${JSON.stringify(last)}`] : []),
              ],
              sort: 'id asc',
              limit: PAGE,
              withTotal: false,
            },
          })
          .execute()
      ).body
      yield* results
      if (results.length < PAGE) {
        return
      }
      last = results.at(-1)!.id
    }
  }

  private async deleteCountedBefore(to: number) {
    for (;;) {
      const { results } = (
        await this.client
          .customObjects()
          .withContainer({ container: COUNTED_ORDERS })
          .get({
            queryArgs: {
              where: `value(at < ${to})`,
              limit: PAGE,
              withTotal: false,
            },
          })
          .execute()
      ).body
      for (let i = 0; i < results.length; i += DELETES_AT_ONCE) {
        await Promise.all(
          results
            .slice(i, i + DELETES_AT_ONCE)
            .map(({ key }) =>
              unlessMissing(
                this.client
                  .customObjects()
                  .withContainerAndKey({ container: COUNTED_ORDERS, key })
                  .delete()
                  .execute()
              )
            )
        )
      }
      if (results.length < PAGE) {
        return
      }
    }
  }
}
