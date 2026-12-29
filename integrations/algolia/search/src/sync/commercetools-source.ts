import type {
  AttributeDefinition,
  ProductProjection,
  ProductSelection,
  ProductSelectionAssignment,
  ProductType,
  Store,
} from '@commercetools/platform-sdk'
import type {
  ProductSelectionMode,
  StoreProductSelection,
} from '@core/contracts/product/store-assortment'
import {
  EXCLUDED_ATTR_NAMES,
  FACETABLE_TYPES,
  PRODUCT_TYPES_FETCH_LIMIT,
} from '@config/constants'
import type { FacetableFieldType } from '@config/constants'
import { LANGUAGES } from '../mappers/algolia-record'
import type { FilterableAttribute } from '../mappers/algolia-record'

const BATCH_SIZE = 100
const SELECTION_PRODUCTS_PAGE_SIZE = 500

export interface CommercetoolsConfig {
  authUrl: string
  apiUrl: string
  projectKey: string
  clientId: string
  clientSecret: string
}

/** Reads a path of the project with a token that has not expired. */
export type Read = <T>(path: string, description: string) => Promise<T>

// ---- HTTP error checking ----
async function fetchJson<T>(
  fetchFn: typeof fetch,
  url: string,
  // eslint-disable-next-line no-undef
  init?: RequestInit,
  description?: string
): Promise<T> {
  const response = await fetchFn(url, init)
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    throw new Error(
      `HTTP ${response.status} ${response.statusText}` +
        (description ? ` (${description})` : '') +
        (body ? `\n${body}` : '')
    )
  }
  return response.json() as Promise<T>
}

// ---- CT auth ----
interface CtAuth {
  token: string
  expiresAt: number
}

async function authenticate(
  fetchFn: typeof fetch,
  { authUrl, clientId, clientSecret }: CommercetoolsConfig
): Promise<CtAuth> {
  const data = await fetchJson<{ access_token: string; expires_in: number }>(
    fetchFn,
    `${authUrl}/oauth/token`,
    {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    },
    'CT auth'
  )
  // Refresh 60s before actual expiry to avoid mid-request failures
  const expiresAt = Date.now() + (data.expires_in - 60) * 1000
  return { token: data.access_token, expiresAt }
}

export async function createRead(
  config: CommercetoolsConfig,
  fetchFn: typeof fetch
): Promise<Read> {
  let auth = await authenticate(fetchFn, config)
  return async (path, description) => {
    if (Date.now() >= auth.expiresAt) {
      console.log('  Token expired, refreshing...')
      auth = await authenticate(fetchFn, config)
    }
    return fetchJson(
      fetchFn,
      `${config.apiUrl}/${config.projectKey}/${path}`,
      { headers: { Authorization: `Bearer ${auth.token}` } },
      description
    )
  }
}

// ---- paging ----
interface Cursor<T> {
  sort: string
  after: (lastId: string) => string
  idOf: (item: T) => string
}

const BY_ID: Cursor<{ id: string }> = {
  sort: 'id asc',
  after: (lastId) => `id > "${lastId}"`,
  idOf: (item) => item.id,
}

const BY_PRODUCT_ID: Cursor<ProductSelectionAssignment> = {
  sort: 'product.id asc',
  after: (lastId) => `product(id > "${lastId}")`,
  idOf: (assigned) => assigned.product.id,
}

/** Every page of a query, by the last id seen: commercetools refuses an offset above 10,000. */
async function* pages<T>(
  read: Read,
  path: string,
  limit: number,
  { sort, after, idOf }: Cursor<T>,
  filter: Record<string, string> = {}
): AsyncGenerator<T[]> {
  let lastId: string | undefined
  let page: T[]
  do {
    const params = new URLSearchParams({
      ...filter,
      limit: String(limit),
      sort,
      withTotal: 'false',
      ...(lastId && { where: after(lastId) }),
    })
    const from = lastId ? `after ${lastId}` : 'from the start'
    page = (
      await read<{ results: T[] }>(`${path}?${params}`, `${path} ${from}`)
    ).results
    yield page
    lastId = page.length ? idOf(page[page.length - 1]!) : undefined
  } while (page.length === limit)
}

/** The published products, page by page. */
export const productPages = (read: Read): AsyncGenerator<ProductProjection[]> =>
  pages<ProductProjection>(read, 'product-projections', BATCH_SIZE, BY_ID, {
    staged: 'false',
  })

// ---- filterable attributes ----
export async function fetchFilterableAttributes(
  read: Read
): Promise<FilterableAttribute[]> {
  const seen = new Map<string, FilterableAttribute>()
  for await (const page of pages<ProductType>(
    read,
    'product-types',
    PRODUCT_TYPES_FETCH_LIMIT,
    BY_ID
  )) {
    for (const attr of page.flatMap(
      (pt): AttributeDefinition[] => pt.attributes ?? []
    )) {
      if (seen.has(attr.name)) {
        continue
      }
      if (!attr.isSearchable) {
        continue
      }
      if (!FACETABLE_TYPES.has(attr.type.name as FacetableFieldType)) {
        continue
      }
      if (EXCLUDED_ATTR_NAMES.has(attr.name)) {
        continue
      }
      seen.set(attr.name, {
        name: attr.name,
        label: attr.label,
        fieldType: attr.type.name as FilterableAttribute['fieldType'],
      })
    }
  }
  return Array.from(seen.values())
}

// ---- store assortment ----
const isKnownMode = (mode: unknown): mode is ProductSelectionMode =>
  mode === 'Individual' || mode === 'IndividualExclusion'

async function fetchSelectionProducts(
  read: Read,
  selectionId: string
): Promise<StoreProductSelection['products']> {
  const products: Record<string, StoreProductSelection['products'][string]> = {}
  for await (const page of pages(
    read,
    `product-selections/${selectionId}/products`,
    SELECTION_PRODUCTS_PAGE_SIZE,
    BY_PRODUCT_ID
  )) {
    for (const assigned of page) {
      products[assigned.product.id] = {
        ...(assigned.variantSelection && {
          variantSelection: {
            type: assigned.variantSelection.type,
            variants: assigned.variantSelection.skus,
          },
        }),
        ...(assigned.variantExclusion && {
          variantExclusion: assigned.variantExclusion.skus,
        }),
      }
    }
  }
  return products
}

/** Each language's store selections. */
export async function fetchStoreSelections(
  read: Read,
  storeKeys: Record<string, string>
): Promise<Record<string, StoreProductSelection[]>> {
  const result: Record<string, StoreProductSelection[]> = {}
  for (const lang of LANGUAGES) {
    const storeKey = storeKeys[lang]
    const store = await read<Store>(
      `stores/key=${encodeURIComponent(storeKey)}?expand=productSelections[*].productSelection`,
      `fetch store ${storeKey}`
    )
    result[lang] = []
    for (const setting of store.productSelections ?? []) {
      const selection = setting.productSelection.obj as
        | ProductSelection
        | undefined
      const mode = selection?.mode
      if (!isKnownMode(mode)) {
        throw new Error(
          `Product selection ${setting.productSelection.id} of store ${storeKey} has no known mode.`
        )
      }
      result[lang].push({
        mode,
        active: setting.active,
        products: await fetchSelectionProducts(
          read,
          setting.productSelection.id
        ),
      })
    }
    console.log(
      `  ${lang} (store ${storeKey}): ${result[lang].length} product selections`
    )
  }
  return result
}
