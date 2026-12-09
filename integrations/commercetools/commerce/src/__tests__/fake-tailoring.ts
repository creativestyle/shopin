import { mock } from 'node:test'
import { TailoredSlugs } from '../config/tailored-slugs'

type TailoringRequest = { queryArgs: Record<string, unknown> }

/** A client's in-store product tailoring query, answering each call with the next of `pages` (an error rejects); then none. */
export function tailoringApi(...pages: (unknown[] | Error)[]) {
  const get = mock.fn<(request: TailoringRequest) => unknown>(() => {
    const page = pages.shift() ?? []
    return {
      execute: () =>
        page instanceof Error
          ? Promise.reject(page)
          : Promise.resolve({ body: { results: page } }),
    }
  })
  const inStoreKeyWithStoreKeyValue = mock.fn<
    (store: { storeKey: string }) => unknown
  >(() => ({ productTailoring: () => ({ get }) }))
  return {
    api: { inStoreKeyWithStoreKeyValue },
    inStoreKeyWithStoreKeyValue,
    get,
  }
}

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
