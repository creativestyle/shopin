import { afterEach, beforeEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import type { AlgoliaClient } from '../create-algolia-client'
import { runSync } from '../sync/run-sync'

const LIVE = 'shop'
const PRODUCTS_PER_PAGE = 100
const MAX_PER_PAGE = 500
const OLD_SETTINGS = {
  typoTolerance: true,
  attributesForFaceting: ['attr_old'],
  replicas: ['virtual(shop_old)'],
}

const ids = (prefix: string, count: number) =>
  Array.from(
    { length: count },
    (_, i) => `${prefix}-${String(i).padStart(4, '0')}`
  )
const product = (id: string) => ({
  id,
  name: { 'en-US': id },
  slug: { 'en-US': id },
  masterVariant: { id: 1 },
})
const productType = (id: string, attribute: string) => ({
  id,
  attributes: [
    {
      name: attribute,
      label: { 'en-US': attribute },
      type: { name: 'text' },
      isSearchable: true,
    },
  ],
})

/** commercetools: answers a query sorted by id, after the id its `where` names, at most `limit` items. */
function fakeCommercetools({
  products = ids('p', 250),
  types = [productType('t', 'color')],
  selected = [] as string[],
  tokenSeconds = 3600,
  failOn = (() => false) as (url: URL) => boolean,
} = {}) {
  const requests: Array<{ url: URL; token?: string }> = []
  let tokens = 0
  const fetch = async (input: unknown, init?: { headers?: unknown }) => {
    const url = new URL(String(input))
    const headers = init?.headers as Record<string, string>
    if (url.pathname === '/oauth/token') {
      tokens += 1
      return Response.json({
        access_token: `token-${tokens}`,
        expires_in: tokenSeconds,
      })
    }
    requests.push({ url, token: headers.Authorization })
    if (failOn(url)) {
      return new Response('down', { status: 503 })
    }
    if (url.pathname.startsWith('/project/stores/')) {
      const productSelection = { id: 'sel', obj: { mode: 'Individual' } }
      return Response.json({
        productSelections: selected.length
          ? [{ active: true, productSelection }]
          : [],
      })
    }
    const lists: Record<string, Array<{ id: string; item: unknown }>> = {
      '/project/product-projections': products.map((id) => ({
        id,
        item: product(id),
      })),
      '/project/product-types': types.map((item) => ({ id: item.id, item })),
      '/project/product-selections/sel/products': selected.map((id) => ({
        id,
        item: { product: { id } },
      })),
    }
    const after = /id > "([^"]+)"/.exec(url.searchParams.get('where') ?? '')
    const results = lists[url.pathname]!.filter(
      ({ id }) => !after || id > after[1]!
    )
      .slice(0, Number(url.searchParams.get('limit')))
      .map(({ item }) => item)
    return Response.json({ results })
  }
  const to = (path: string) =>
    requests.filter(({ url }) => url.pathname === `/project/${path}`)
  return { fetch: fetch as typeof globalThis.fetch, requests, to }
}

interface FakeIndex {
  records: string[]
  settings: Record<string, unknown>
}
type Call = { method: string; index: string; settings?: object }

/** Algolia: keeps each index's records and settings, and refuses what needs a task nobody waited for. */
function fakeAlgolia(
  failOn: (call: Call, calls: Call[]) => boolean = () => false
) {
  const indices = new Map<string, FakeIndex>([
    [LIVE, { records: ['old'], settings: OLD_SETTINGS }],
  ])
  const calls: Call[] = []
  const open = new Map<number, string>()
  let lastTask = 0
  const at = (name: string): FakeIndex => {
    if (!indices.has(name)) {
      indices.set(name, { records: [], settings: {} })
    }
    return indices.get(name)!
  }
  const task = (call: Call) => {
    calls.push(call)
    if (failOn(call, calls)) {
      throw new Error(`Algolia refused ${call.method}`)
    }
    open.set((lastTask += 1), call.index)
    return { taskID: lastTask, updatedAt: '' }
  }
  const settled = (index: string) =>
    assert.ok(![...open.values()].includes(index), `a task on ${index} is open`)
  const client = {
    operationIndex: async ({
      indexName,
      operationIndexParams: { operation, destination, scope },
    }: {
      indexName: string
      operationIndexParams: {
        operation: string
        destination: string
        scope?: string[]
      }
    }) => {
      if (operation === 'copy') {
        assert.deepEqual(scope, ['settings', 'rules', 'synonyms'])
        const response = task({ method: 'copy', index: destination })
        const { replicas, ...settings } = at(destination).settings
        assert.equal(replicas, undefined)
        at(destination).settings = { ...settings, ...at(indexName).settings }
        delete at(destination).settings.replicas
        return response
      }
      settled(indexName)
      const response = task({ method: 'move', index: indexName })
      const { replicas } = at(destination).settings
      const { records, settings } = at(indexName)
      indices.set(destination, { records, settings: { ...settings, replicas } })
      indices.delete(indexName)
      return response
    },
    setSettings: async ({
      indexName,
      indexSettings,
    }: {
      indexName: string
      indexSettings: object
    }) => {
      if ('customRanking' in indexSettings) {
        settled(LIVE)
      }
      const response = task({
        method: 'setSettings',
        index: indexName,
        settings: indexSettings,
      })
      at(indexName).settings = { ...at(indexName).settings, ...indexSettings }
      return response
    },
    saveObjects: async ({
      indexName,
      objects,
    }: {
      indexName: string
      objects: Array<{ objectID: string }>
    }) => {
      const response = task({ method: 'saveObjects', index: indexName })
      at(indexName).records.push(...objects.map((o) => o.objectID))
      return [response]
    },
    waitForTask: async ({ taskID }: { taskID: number }) => {
      open.delete(taskID)
    },
    deleteIndex: async ({ indexName }: { indexName: string }) => {
      task({ method: 'deleteIndex', index: indexName })
      indices.delete(indexName)
    },
  }
  return { algolia: client as unknown as AlgoliaClient, indices, calls }
}

const sync = (
  source: ReturnType<typeof fakeCommercetools>,
  target: ReturnType<typeof fakeAlgolia>,
  dryRun = false
) =>
  runSync(
    {
      commercetools: {
        authUrl: 'https://auth.test',
        apiUrl: 'https://api.test',
        projectKey: 'project',
        clientId: 'id',
        clientSecret: 'secret',
      },
      indexName: LIVE,
      storeKeys: { 'en-US': 'us', 'de-DE': 'eu' },
      dryRun,
    },
    { fetch: source.fetch, algolia: target.algolia }
  )

const assertLiveUntouched = ({
  indices,
  calls,
}: ReturnType<typeof fakeAlgolia>) => {
  assert.deepEqual(
    [...indices],
    [[LIVE, { records: ['old'], settings: OLD_SETTINGS }]]
  )
  assert.ok(!calls.some(({ method }) => method === 'move'))
  assert.ok(!calls.some(({ index }) => index === LIVE))
}

describe('runSync', () => {
  beforeEach(() => {
    mock.method(console, 'log', () => {})
    mock.method(console, 'warn', () => {})
  })
  afterEach(() => mock.restoreAll())

  it('indexes every product of a catalog with more than one page, each page asked for after the last id before it', async () => {
    const source = fakeCommercetools()
    const target = fakeAlgolia()

    await sync(source, target)

    assert.deepEqual(target.indices.get(LIVE)?.records, ids('p', 250))
    const queries = source
      .to('product-projections')
      .map(({ url }) => Object.fromEntries(url.searchParams))
    const query = {
      staged: 'false',
      limit: String(PRODUCTS_PER_PAGE),
      sort: 'id asc',
      withTotal: 'false',
    }
    assert.deepEqual(queries, [
      query,
      { ...query, where: 'id > "p-0099"' },
      { ...query, where: 'id > "p-0199"' },
    ])
    // Product Projection Search cannot be activated on newer projects
    assert.ok(!source.requests.some(({ url }) => /search/.test(url.pathname)))
  })

  it('leaves the live index as it was when a middle page cannot be read, and removes the temporary one', async () => {
    const target = fakeAlgolia()
    const source = fakeCommercetools({
      failOn: (url) => url.searchParams.get('where') === 'id > "p-0099"',
    })

    await assert.rejects(sync(source, target), /HTTP 503/)

    assert.ok(target.calls.some(({ method }) => method === 'saveObjects'))
    assertLiveUntouched(target)
  })

  it('reports the failure itself, and the index that is left, when the key may not delete the temporary index', async () => {
    const target = fakeAlgolia(({ method }) => method === 'deleteIndex')
    const source = fakeCommercetools({
      failOn: (url) => url.searchParams.has('where'),
    })

    await assert.rejects(sync(source, target), /HTTP 503/)

    const warn = console.warn as unknown as ReturnType<typeof mock.fn>
    assert.match(String(warn.mock.calls[0]?.arguments[0]), /shop_tmp_/)
  })

  it('makes an attribute found only on the last page of product types a facet', async () => {
    const types = ids('t', MAX_PER_PAGE + 1).map((id, i) =>
      productType(id, i === MAX_PER_PAGE ? 'lastPage' : 'color')
    )
    const target = fakeAlgolia()

    await sync(fakeCommercetools({ types }), target)

    const { attributesForFaceting, userData } =
      target.indices.get(LIVE)!.settings
    assert.ok((attributesForFaceting as string[]).includes('attr_lastPage'))
    assert.deepEqual(
      (
        userData as { filterableAttributes: Array<{ name: string }> }
      ).filterableAttributes.map(({ name }) => name),
      ['color', 'lastPage']
    )
  })

  it('brings its settings to the live index with the move, over the ones copied last', async () => {
    const target = fakeAlgolia()

    await sync(fakeCommercetools(), target)

    const { calls } = target
    const move = calls.findIndex(({ method }) => method === 'move')
    assert.ok(!calls.slice(0, move).some(({ index }) => index === LIVE))
    assert.deepEqual(
      calls.slice(move - 2, move).map(({ method }) => method),
      ['copy', 'setSettings']
    )
    const { settings } = target.indices.get(LIVE)!
    assert.equal(settings.typoTolerance, false)
    assert.ok(
      (settings.attributesForFaceting as string[]).includes('attr_color')
    )
    // After the move only the replicas, then each one's ranking (the fake refuses a ranking before its replica exists)
    const [replicas, ...rankings] = calls.slice(move + 1)
    assert.equal(replicas?.index, LIVE)
    assert.deepEqual(Object.keys(replicas?.settings ?? {}), ['replicas'])
    assert.deepEqual(
      rankings.map(({ index }) => `virtual(${index})`),
      (replicas?.settings as { replicas: string[] }).replicas
    )
    assert.ok(rankings.length > 0)
  })

  it('leaves the live index as it was when the settings are refused after the last page', async () => {
    const target = fakeAlgolia(
      ({ method }, calls) =>
        method === 'setSettings' &&
        calls.some((call) => call.method === 'saveObjects')
    )

    await assert.rejects(
      sync(fakeCommercetools(), target),
      /refused setSettings/
    )

    assertLiveUntouched(target)
  })

  it('says that the new records are sent when a step after the move fails', async () => {
    const target = fakeAlgolia(
      ({ method, index }) => method === 'setSettings' && index === LIVE
    )

    await assert.rejects(
      sync(fakeCommercetools(), target),
      /new records were sent to "shop".*Check it and run the sync again/
    )

    assert.ok(!target.calls.some(({ method }) => method === 'deleteIndex'))
  })

  it("reads a store's selection past its first page", async () => {
    const products = ids('p', MAX_PER_PAGE + 2)
    const source = fakeCommercetools({
      products,
      selected: products.slice(0, MAX_PER_PAGE + 1),
    })
    const saved: Array<Record<string, unknown>> = []
    const target = fakeAlgolia()
    const { saveObjects } = target.algolia
    target.algolia.saveObjects = async (options) => {
      saved.push(...options.objects)
      return saveObjects(options)
    }

    await sync(source, target)

    const where = source
      .to('product-selections/sel/products')
      .map(({ url }) => url.searchParams.get('where'))
    assert.deepEqual(where.slice(0, 2), [null, 'product(id > "p-0499")'])
    assert.deepEqual(
      saved
        .filter((record) => record.outOfAssortmentLanguages)
        .map(({ objectID }) => objectID),
      ['p-0501']
    )
  })

  it('refreshes an expired token before each request, product types included', async () => {
    const types = ids('t', MAX_PER_PAGE + 1).map((id) =>
      productType(id, 'color')
    )
    // The sync renews 60 s early, so a 60 s token is always expired
    const source = fakeCommercetools({ types, tokenSeconds: 60 })

    await sync(source, fakeAlgolia())

    assert.equal(source.to('product-types').length, 2)
    const tokens = source.requests.map(({ token }) => token)
    assert.equal(new Set(tokens).size, tokens.length)
    assert.ok(!tokens.includes('Bearer token-1'))
  })

  it('reads every page and never calls Algolia in a dry run', async () => {
    const source = fakeCommercetools()
    const target = fakeAlgolia()

    await sync(source, target, true)

    assert.equal(source.to('product-projections').length, 3)
    assert.deepEqual(target.calls, [])
  })

  for (const dryRun of [false, true]) {
    it(`refuses an empty catalog${dryRun ? ' in a dry run too' : ' and keeps the live index'}`, async () => {
      const target = fakeAlgolia()

      await assert.rejects(
        sync(fakeCommercetools({ products: [] }), target, dryRun),
        /no published products; the index "shop" is unchanged/
      )

      assertLiveUntouched(target)
    })
  }

  it('gives two runs different temporary indices, under the prefix the write key is limited to', async () => {
    const names = []
    for (const target of [fakeAlgolia(), fakeAlgolia()]) {
      await sync(fakeCommercetools(), target)
      names.push(target.calls[0]!.index)
    }

    assert.notEqual(names[0], names[1])
    assert.ok(names.every((name) => name.startsWith('shop_tmp_')))
  })
})
