import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  chmodSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ShopConfig } from '@core/integration-kit'
import { shopScopes } from '@integrations/commercetools-core'
import { bootstrap, canType, WRITE_SCOPES, type Ask } from '../bootstrap'
import { KINDS, loadSnapshot } from '../snapshot'
import { API, AUTH, fakeProject, KEY } from './fake-project'

const SENTINEL = 'ADMIN-SENTINEL-5e1f9c'
const ADMIN = {
  admin: { secret: SENTINEL, scopes: ['manage_project', 'manage_api_clients'] },
}
const ADMIN_ENV = {
  COMMERCETOOLS_ADMIN_CLIENT_ID: 'admin',
  COMMERCETOOLS_ADMIN_CLIENT_SECRET: SENTINEL,
}
const SHOP: ShopConfig = {
  demo: false,
  commerce: {
    use: 'commercetools',
    options: { storeKeys: { 'en-US': 'us-store', 'de-DE': 'eu-store' } },
  },
  auth: 'commercetools',
}
const snapshot = loadSnapshot()
const snapshotKeys = KINDS.flatMap((kind) =>
  snapshot[kind.path].map((draft) => `${kind.path}/${draft.key}`)
)

async function run(
  project: ReturnType<typeof fakeProject>,
  options: {
    env?: Record<string, string>
    ask?: Ask
    shop?: ShopConfig
    root?: string
  } = {}
) {
  const root = options.root ?? mkdtempSync(join(tmpdir(), 'bootstrap-'))
  const lines: string[] = []
  const code = await bootstrap({
    shop: options.shop ?? SHOP,
    env: {
      COMMERCETOOLS_PROJECT_KEY: KEY,
      COMMERCETOOLS_API_URL: API,
      COMMERCETOOLS_AUTH_URL: AUTH,
      ...options.env,
    },
    envFile: join(root, '.env'),
    fetch: project.fetch,
    ask: options.ask,
    log: (line) => lines.push(line),
    wait: { everyMs: 1, limitMs: 5 },
  })
  return { code, out: lines.join('\n'), root }
}

const clientScopes = (project: ReturnType<typeof fakeProject>) =>
  (
    project.requests.find((r) => r.path === '/api-clients')?.body as {
      scope: string
    }
  ).scope.split(' ')

const scopesOf = (outsideSignIn: boolean) =>
  shopScopes(outsideSignIn).map((need) => `${[need].flat()[0]}:${KEY}`)

const created = (project: ReturnType<typeof fakeProject>) =>
  project
    .writes()
    .filter((r) => r.path !== '/' && r.path !== '/api-clients')
    .map((r) => `${r.path.slice(1)}/${(r.body as { key: string }).key}`)

describe('commercetools bootstrap', () => {
  it('sets up an empty project from the snapshot, in order, with no category or product', async () => {
    const project = fakeProject({ clients: ADMIN })
    const { code, out } = await run(project, { env: ADMIN_ENV })
    assert.equal(code, 0)
    assert.deepEqual(created(project), snapshotKeys)
    assert.match(out, /Restart a running BFF/)
  })

  it('a second run sends no write and leaves every version as it was', async () => {
    const project = fakeProject({ clients: ADMIN })
    const first = await run(project, { env: ADMIN_ENV })
    const versions = JSON.stringify(project.resources)
    const writes = project.writes().length
    const env = Object.fromEntries(
      readFileSync(join(first.root, '.env'), 'utf8')
        .trim()
        .split('\n')
        .map((line) => line.split('='))
    )
    const second = await run(project, { env: { ...ADMIN_ENV, ...env } })
    assert.equal(second.code, 0)
    assert.deepEqual(project.writes().slice(writes), [])
    assert.equal(JSON.stringify(project.resources), versions)
    assert.match(second.out, /already set .*kept, no new API client/)
    assert.doesNotMatch(second.out, /Restart/)
  })

  for (const [path, admin] of [
    ['environment', { env: ADMIN_ENV }],
    [
      'terminal',
      {
        ask: async (_q: string, secret: boolean) =>
          secret ? SENTINEL : 'admin',
      },
    ],
  ] as const) {
    it(`writes the admin API client (from the ${path}) to no file: its secret is found nowhere under the root after a run`, async () => {
      const project = fakeProject({ clients: ADMIN })
      const { code, out, root } = await run(project, admin)
      assert.equal(code, 0)
      const files = readdirSync(root, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name))
      assert.ok(files.length > 0)
      for (const file of files) {
        assert.ok(!readFileSync(file, 'utf8').includes(SENTINEL), file)
      }
      assert.ok(!out.includes(SENTINEL))
    })
  }

  it("creates the shop's API client with exactly its scopes and writes only its credentials to .env", async () => {
    const project = fakeProject({ clients: ADMIN })
    const root = mkdtempSync(join(tmpdir(), 'bootstrap-'))
    writeFileSync(
      join(root, '.env'),
      'KEEP=me\nCOMMERCETOOLS_CLIENT_ID=\nCOMMERCETOOLS_CLIENT_SECRET=old\n# COMMERCETOOLS_ADMIN_CLIENT_ID=\nX_COMMERCETOOLS_CLIENT_ID=y\n'
    )
    const { out } = await run(project, { env: ADMIN_ENV, root })
    assert.deepEqual(clientScopes(project), scopesOf(false))
    assert.match(
      readFileSync(join(root, '.env'), 'utf8'),
      /^KEEP=me\n# COMMERCETOOLS_ADMIN_CLIENT_ID=\nX_COMMERCETOOLS_CLIENT_ID=y\nCOMMERCETOOLS_CLIENT_ID=client-\d+\nCOMMERCETOOLS_CLIENT_SECRET=secret-of-client-\d+\n$/
    )
    assert.match(out, /delete the admin API client.*Developer settings/)
  })

  it('leaves .env readable by its owner only, also when it was readable by others', async () => {
    const project = fakeProject({ clients: ADMIN })
    const root = mkdtempSync(join(tmpdir(), 'bootstrap-'))
    writeFileSync(join(root, '.env'), 'KEEP=me\n', { mode: 0o644 })
    await run(project, { env: ADMIN_ENV, root })
    assert.equal(statSync(join(root, '.env')).mode & 0o777, 0o600)
  })

  for (const setting of ['COMMERCETOOLS_AUTH_URL', 'COMMERCETOOLS_API_URL']) {
    it(`sends no credential when ${setting} is not https`, async () => {
      const project = fakeProject({ clients: ADMIN })
      const { code, out } = await run(project, {
        env: { ...ADMIN_ENV, [setting]: 'http://plain.test' },
      })
      assert.equal(code, 1)
      assert.match(out, new RegExp(`${setting} must be an https URL`))
      assert.deepEqual(project.requests, [])
    })
  }

  for (const auth of [undefined, 'mock', ['commercetools', 'mock']]) {
    it(`a shop that signs in outside commercetools (auth ${JSON.stringify(auth)}) gives its client the outside sign-in scopes`, async () => {
      const project = fakeProject({ clients: ADMIN })
      await run(project, { env: ADMIN_ENV, shop: { ...SHOP, auth } })
      assert.deepEqual(clientScopes(project), scopesOf(true))
    })
  }

  it('stops before any request when a language is mapped to a store without it, naming the fix', async () => {
    const project = fakeProject({ clients: ADMIN })
    const { code, out } = await run(project, {
      env: {
        ...ADMIN_ENV,
        COMMERCETOOLS_STORE_KEYS: 'en-US:us-store,de-DE:us-store',
      },
      shop: { ...SHOP, commerce: 'commercetools' },
    })
    assert.equal(code, 1)
    assert.match(
      out,
      /maps de-DE to the store us-store, whose languages are en-US\. Fix: map de-DE to eu-store/
    )
    assert.deepEqual(project.requests, [])
  })

  it('with a client holding exactly the write scopes (no manage_project), sets up the project', async () => {
    const project = fakeProject({
      clients: { shop: { secret: 's', scopes: [...WRITE_SCOPES] } },
    })
    const { code, out } = await run(project, {
      env: {
        COMMERCETOOLS_CLIENT_ID: 'shop',
        COMMERCETOOLS_CLIENT_SECRET: 's',
      },
    })
    assert.equal(code, 0, out)
    assert.deepEqual(created(project), snapshotKeys)
  })

  it('stops before any request to the project when an admin client cannot create API clients', async () => {
    const project = fakeProject({
      clients: { admin: { secret: SENTINEL, scopes: ['manage_project'] } },
    })
    const { code, out } = await run(project, { env: ADMIN_ENV })
    assert.equal(code, 1)
    assert.match(out, /lacks manage_api_clients/)
    assert.deepEqual(project.requests, [])
  })

  for (const name of Object.keys(ADMIN_ENV)) {
    it(`refuses an admin API client kept in .env (${name}), before any request`, async () => {
      const project = fakeProject({ clients: ADMIN })
      const root = mkdtempSync(join(tmpdir(), 'bootstrap-'))
      writeFileSync(join(root, '.env'), `${name}=x\n`)
      const { code, out } = await run(project, { env: ADMIN_ENV, root })
      assert.equal(code, 1)
      assert.match(
        out,
        /holds COMMERCETOOLS_ADMIN_CLIENT_ID or COMMERCETOOLS_ADMIN_CLIENT_SECRET/
      )
      assert.deepEqual(project.requests, [])
    })
  }

  it('names COMMERCETOOLS_PROJECT_KEY when the client belongs to another project', async () => {
    const project = fakeProject({ clients: ADMIN })
    const { code, out } = await run(project, {
      env: { ...ADMIN_ENV, COMMERCETOOLS_PROJECT_KEY: 'shop-tset' },
    })
    assert.equal(code, 1)
    assert.match(
      out,
      new RegExp(
        `belongs to the project ${KEY}, not shop-tset\\. Fix: COMMERCETOOLS_PROJECT_KEY`
      )
    )
    assert.deepEqual(project.requests, [])
  })

  for (const [settings, lacks] of [
    [{ languages: ['en-US', 'de'] }, 'de-DE'],
    [{ countries: ['DE'] }, 'US'],
    [{ currencies: ['USD'] }, 'EUR'],
  ] as const) {
    it(`stops before any write when the project settings lack ${lacks}, which the shop uses`, async () => {
      const project = fakeProject({ clients: ADMIN, ...settings })
      const { code, out } = await run(project, { env: ADMIN_ENV })
      assert.equal(code, 1)
      assert.match(out, new RegExp(`project settings lack ${lacks},`))
      assert.deepEqual(project.writes(), [])
    })
  }

  it('does not refuse a zone the snapshot does not hold', async () => {
    const project = fakeProject({
      clients: ADMIN,
      resources: { zones: [{ key: 'other-zone' }] },
    })
    assert.equal((await run(project, { env: ADMIN_ENV })).code, 0)
    assert.deepEqual(created(project), snapshotKeys)
  })

  for (const [failure, says] of [
    ['fail', /delete any shopin-storefront/],
    ['no-secret', /created the API client client-\d+ but sent no secret/],
    [
      'env',
      /Created the API client client-\d+, but could not write .*Delete that client/,
    ],
  ] as const) {
    it(`names the API client to delete when the run stops after creating it (${failure})`, async () => {
      const project = fakeProject({
        clients: ADMIN,
        apiClient: failure === 'env' ? 'ok' : failure,
      })
      const root = mkdtempSync(join(tmpdir(), 'bootstrap-'))
      // a folder nobody may write to: .env cannot be created
      chmodSync(root, failure === 'env' ? 0o500 : 0o700)
      const { code, out } = await run(project, { env: ADMIN_ENV, root })
      chmodSync(root, 0o700)
      assert.equal(code, 1)
      assert.match(out, says)
      assert.equal(
        project.requests.filter((r) => r.path === '/api-clients').length,
        1
      )
    })
  }

  it('names the URL setting when commercetools cannot be reached', async () => {
    const project = {
      ...fakeProject({ clients: ADMIN }),
      fetch: () => Promise.reject(new TypeError('fetch failed')),
    }
    const { code, out } = await run(project, { env: ADMIN_ENV })
    assert.equal(code, 1)
    assert.match(
      out,
      /Could not reach https:\/\/auth\.test \(fetch failed\): check COMMERCETOOLS_AUTH_URL/
    )
  })

  it('asks at the terminal for the admin client, its secret hidden', async () => {
    const project = fakeProject({ clients: ADMIN })
    const asked: boolean[] = []
    const ask: Ask = async (_question, secret) => {
      asked.push(secret)
      return secret ? SENTINEL : 'admin'
    }
    const { code } = await run(project, { ask })
    assert.equal(code, 0)
    assert.deepEqual(asked, [false, true])
    assert.ok(project.requests.some((r) => r.path === '/api-clients'))
  })

  it('without a terminal and without the admin variables, skips the client step and names them', async () => {
    const project = fakeProject({
      clients: { shop: { secret: 's', scopes: ['manage_project'] } },
    })
    const { code, out } = await run(project, {
      env: {
        COMMERCETOOLS_CLIENT_ID: 'shop',
        COMMERCETOOLS_CLIENT_SECRET: 's',
      },
    })
    assert.equal(code, 0)
    assert.match(
      out,
      /COMMERCETOOLS_ADMIN_CLIENT_ID and COMMERCETOOLS_ADMIN_CLIENT_SECRET/
    )
    assert.ok(!project.requests.some((r) => r.path === '/api-clients'))
  })

  it('stops before any request to the project when the client lacks a scope, naming it', async () => {
    const project = fakeProject({
      clients: {
        admin: {
          secret: SENTINEL,
          scopes: ['manage_channels', 'manage_types', 'manage_api_clients'],
        },
      },
    })
    const { code, out } = await run(project, { env: ADMIN_ENV })
    assert.equal(code, 1)
    assert.match(out, /lacks .*manage_stores/)
    assert.doesNotMatch(out, /lacks .*manage_channels/)
    assert.deepEqual(project.requests, [])
  })

  it('refuses a project holding what is not in the snapshot, naming it, and writes nothing', async () => {
    const project = fakeProject({
      clients: ADMIN,
      resources: {
        channels: [{ key: 'us-distribution' }, { key: 'shop-x' }],
        products: [{ id: 'p-1' }],
      },
    })
    const { code, out } = await run(project, { env: ADMIN_ENV })
    assert.equal(code, 1)
    assert.match(out, /channel shop-x\n/)
    assert.match(out, /product without a key \(id p-1\)/)
    assert.match(out, /Start from an empty commercetools project/)
    assert.deepEqual(project.writes(), [])
  })

  for (const [path, name] of [
    ['stores', 'store'],
    ['types', 'type'],
    ['product-types', 'product type'],
    ['tax-categories', 'tax category'],
    ['shipping-methods', 'shipping method'],
    ['categories', 'category'],
  ] as const) {
    it(`refuses a ${name} the snapshot does not hold, naming it, and writes nothing`, async () => {
      const project = fakeProject({
        clients: ADMIN,
        resources: { [path]: [{ key: 'foreign-1' }] },
      })
      const { code, out } = await run(project, { env: ADMIN_ENV })
      assert.equal(code, 1)
      assert.match(out, new RegExp(`\\n  ${name} foreign-1\\n`))
      assert.deepEqual(project.writes(), [])
    })
  }

  it('counts what one page does not show of a refused kind', async () => {
    const project = fakeProject({
      clients: ADMIN,
      resources: {
        channels: Array.from({ length: 502 }, (_, i) => ({ key: `c-${i}` })),
      },
    })
    const { code, out } = await run(project, { env: ADMIN_ENV })
    assert.equal(code, 1)
    assert.match(out, /channel c-0, .*c-499 and 2 more\n/)
    assert.deepEqual(project.writes(), [])
  })

  it('after a run stopped halfway, creates only what is missing', async () => {
    const project = fakeProject({
      clients: ADMIN,
      resources: {
        channels: snapshot.channels,
        types: snapshot.types.slice(0, 1),
      },
    })
    const { code } = await run(project, { env: ADMIN_ENV })
    assert.equal(code, 0)
    assert.deepEqual(
      created(project),
      snapshotKeys.filter(
        (key) =>
          !key.startsWith('channels/') &&
          key !== `types/${snapshot.types[0]!.key}`
      )
    )
  })

  it('stops at a create commercetools refuses, naming it, and the next run finishes the job', async () => {
    const project = fakeProject({
      clients: ADMIN,
      failCreate: 'stores/eu-store',
    })
    const { code, out } = await run(project, { env: ADMIN_ENV })
    assert.equal(code, 1)
    assert.match(
      out,
      /Creating store eu-store failed: POST \/stores answered 502: <html>Bad Gateway<\/html>\. Run again/
    )
    assert.ok(!project.requests.some((r) => r.path === '/api-clients'))
    const retry = fakeProject({ clients: ADMIN, resources: project.resources })
    assert.equal((await run(retry, { env: ADMIN_ENV })).code, 0)
    assert.deepEqual(created(retry), ['stores/eu-store'])
  })

  it('stops with the fix when the shop config does not use commercetools', async () => {
    const project = fakeProject({ clients: ADMIN })
    const { code, out } = await run(project, {
      env: ADMIN_ENV,
      shop: { demo: false, commerce: 'mock' },
    })
    assert.equal(code, 1)
    assert.match(out, /npm run use commerce commercetools/)
    assert.deepEqual(project.requests, [])
  })

  it('stops when the shop config names a store the snapshot does not hold', async () => {
    const project = fakeProject({ clients: ADMIN })
    const { code, out } = await run(project, {
      env: {
        ...ADMIN_ENV,
        COMMERCETOOLS_STORE_KEYS: 'en-US:us-store,de-DE:de-store',
      },
      shop: { ...SHOP, commerce: 'commercetools' },
    })
    assert.equal(code, 1)
    assert.match(out, /names the store de-store/)
    assert.deepEqual(project.requests, [])
  })
})

describe('canType', () => {
  it('at a terminal, without CI or --yes: somebody can type', () => {
    assert.equal(canType(true, {}, ['node', 'cli.js']), true)
  })

  it('no terminal: nobody can type', () => {
    assert.equal(canType(undefined, {}, []), false)
  })

  it('CI set: nobody can type', () => {
    assert.equal(canType(true, { CI: 'true' }, []), false)
  })

  it('--yes: nobody can type', () => {
    assert.equal(canType(true, {}, ['node', 'cli.js', '--yes']), false)
  })
})

describe('Product Search indexing', () => {
  it('switches indexing on when it is off and reports when it has finished', async () => {
    const project = fakeProject({ clients: ADMIN })
    const { out } = await run(project, { env: ADMIN_ENV })
    const updates = project.writes().filter((r) => r.path === '/')
    assert.deepEqual(
      updates.map((r) => r.body),
      [
        {
          version: 1,
          actions: [
            {
              action: 'changeProductSearchIndexingEnabled',
              enabled: true,
              mode: 'ProductsSearch',
            },
          ],
        },
      ]
    )
    assert.match(out, /Product Search indexing finished/)
  })

  it('sends no second update while indexing is still running', async () => {
    const project = fakeProject({
      clients: ADMIN,
      indexing: 'Indexing',
      pollsUntilActivated: 2,
    })
    const { out } = await run(project, { env: ADMIN_ENV })
    assert.ok(!project.writes().some((r) => r.path === '/'))
    assert.match(out, /Product Search indexing finished/)
  })

  it('stops when indexing does not start, never saying it is still indexing', async () => {
    const project = fakeProject({ clients: ADMIN, afterSwitch: 'Deactivated' })
    const { code, out } = await run(project, { env: ADMIN_ENV })
    assert.equal(code, 1)
    assert.match(out, /indexing did not start \(status Deactivated\)/)
    // what was created before the stop still needs the restart
    assert.match(out, /Restart a running BFF/)
    assert.match(out, /delete the admin API client/)
    assert.doesNotMatch(out, /still indexing|finished/)
  })

  it('sends no update when indexing is already on', async () => {
    const project = fakeProject({ clients: ADMIN, indexing: 'Activated' })
    await run(project, { env: ADMIN_ENV })
    assert.ok(!project.writes().some((r) => r.path === '/'))
  })

  it('never says finished while the status is not Activated', async () => {
    const project = fakeProject({
      clients: ADMIN,
      pollsUntilActivated: Infinity,
    })
    const { code, out } = await run(project, { env: ADMIN_ENV })
    assert.equal(code, 0)
    assert.match(
      out,
      /still indexing after .*Merchant Center shows when it is done/
    )
    assert.doesNotMatch(out, /finished/)
  })
})
