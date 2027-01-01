import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { PlatformAnswerError, parseAnswer } from '../platform-answer'
import { malformedAnswerContract } from '../testing'

type Issue = { path: PropertyKey[]; code?: string }

/** A schema that refuses with these issues, or answers what it was given. */
const schema = (...issues: Issue[]) => ({
  safeParse: (answer: unknown) =>
    issues.length
      ? { success: false as const, error: { issues } }
      : { success: true as const, data: answer },
})
const codeOf = (...issues: Issue[]) => {
  try {
    parseAnswer('vendor carts.get', schema(...issues), {})
  } catch (error) {
    assert.ok(error instanceof PlatformAnswerError)
    assert.equal(error.message, error.code)
    return error.code
  }
}

describe('parseAnswer', () => {
  it('gives back what the schema read', () => {
    assert.equal(parseAnswer('vendor carts.get', schema(), 'cart'), 'cart')
  })

  it('names the call, the path and the code of the first wrong field', () => {
    assert.equal(
      codeOf(
        { path: ['lineItems', 0, 'price'], code: 'invalid_type' },
        { path: ['id'], code: 'too_small' }
      ),
      'vendor carts.get lineItems.0.price invalid_type'
    )
    assert.equal(
      codeOf({ path: [] }),
      'vendor carts.get (whole answer) invalid'
    )
  })

  it('writes a key that is not a plain word as *: it can be data of the answer', () => {
    const keys = ['jane@example.com', 'Jane Doe', '4930123456', 'a'.repeat(65)]
    for (const key of keys) {
      assert.equal(
        codeOf({ path: ['facets', key], code: 'invalid_type' }),
        'vendor carts.get facets.* invalid_type'
      )
    }
  })
})

describe('malformedAnswerContract', () => {
  type Product = { id: string; price: number; note?: string }
  const PRODUCT: Product = { id: 'p-1', price: 1299, note: 'unread' }

  /** One call reading `product`: its id and price, checked only in the fields named. */
  const contract = (
    checked: (keyof Product)[],
    map = ({ id, price }: Product): unknown => ({ id, price }),
    tolerated?: string[]
  ) =>
    malformedAnswerContract({
      open: (change) => ({
        getProduct: async () => {
          const product = change('product', PRODUCT) as Product
          for (const key of checked) {
            if (typeof product[key] !== typeof PRODUCT[key]) {
              throw new PlatformAnswerError(`vendor product ${key} wrong`)
            }
          }
          return map(product)
        },
      }),
      tolerated,
    })

  it('finds nothing where each field that is read is checked', async () => {
    assert.deepEqual(await contract(['id', 'price']), [])
  })

  it('reports a field that is mapped unchecked: a price sent as text', async () => {
    assert.deepEqual(await contract(['id']), [
      'getProduct: a wrong product.price is not refused',
    ])
  })

  it('reports an empty answer that reads as another one', async () => {
    assert.deepEqual(await contract([], ({ id }) => id ?? 'not found'), [
      'getProduct: a wrong product is not refused',
      'getProduct: a wrong product.id is not refused',
    ])
  })

  it('reports an error of another kind, which would answer 500', async () => {
    const problems = await contract(['id'], ({ price }) => price.toFixed(2))

    assert.equal(problems.length, 1)
    assert.match(problems[0]!, /a wrong product\.price throws TypeError/)
  })

  it('accepts what is left out on purpose, and reports an entry nothing is left out for', async () => {
    const leaveOut = ({ id, price }: Product) =>
      typeof price === 'number' ? { id, price } : { id }

    assert.deepEqual(await contract(['id'], leaveOut, ['product.price']), [])
    assert.deepEqual(
      await contract(['id', 'price'], undefined, ['product.price']),
      ['tolerated product.price: a wrong one is not left out']
    )
  })

  it('reports a call it can prove nothing about', async () => {
    const problems = await malformedAnswerContract({
      open: () => ({
        unwired: async () => 'answer',
        failing: async () => {
          throw new Error('down')
        },
      }),
    })

    assert.deepEqual(problems, [
      'unwired: passes no platform answer through change',
      'failing: fails on the right answers: Error: down',
    ])
  })
})
