import { mock } from 'node:test'
import { TailoredSlugs } from '../config/tailored-slugs'

type TailoringRequest = { queryArgs: Record<string, unknown> }

/** An answered page of tailorings, a failed read, or a read that never answers */
export type Page = unknown[] | Error | Promise<never>

const answer = (page: Page) => ({
  execute: () =>
    page instanceof Promise
      ? page
      : page instanceof Error
        ? Promise.reject(page)
        : Promise.resolve({ body: { results: page } }),
})

/** A client's in-store tailoring query: slug index reads answer `index` in order, product reads `products`; then none. */
export function tailoringApi({
  index = [],
  products = [],
}: { index?: Page[]; products?: Page[] } = {}) {
  const isProductRead = (request: TailoringRequest) =>
    String(request.queryArgs.where).includes('product(')
  const get = mock.fn<(request: TailoringRequest) => unknown>((request) =>
    answer((isProductRead(request) ? products : index).shift() ?? [])
  )
  const inStoreKeyWithStoreKeyValue = mock.fn<
    (store: { storeKey: string }) => unknown
  >(() => ({ productTailoring: () => ({ get }) }))
  const reads = (product: boolean) =>
    get.mock.calls.filter(
      (call) => isProductRead(call.arguments[0]) === product
    ).length
  return {
    api: { inStoreKeyWithStoreKeyValue },
    inStoreKeyWithStoreKeyValue,
    get,
    indexReads: () => reads(false),
    productReads: () => reads(true),
  }
}

/** A read that never answers */
export const pending = () => new Promise<never>(() => {})

/** The tailored-slug index over a client */
export const fakeTailoredSlugs = (client: unknown) =>
  new TailoredSlugs({ getClient: () => client } as never)

/** A product tailoring of the store `eu-store`, as the API answers it */
export const tailoring = (
  id: string,
  productId: string,
  current: Record<string, unknown>,
  published = true
) => ({
  id,
  product: { typeId: 'product', id: productId },
  store: { typeId: 'store', key: 'eu-store' },
  published,
  current,
})

export const image = (name: string, label?: string) => ({
  url: `https://images.test/${name}.png`,
  ...(label && { label }),
})
