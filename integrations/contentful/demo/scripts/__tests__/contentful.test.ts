import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { contentfulSteps, onlyNotEnabled, type Target } from '../lib/contentful'
import { describeError } from '../lib/errors'
import { loadDemoData } from '../lib/load'
import type { Snapshot } from '../lib/snapshot'

const TOKEN = 'secret-management-token-12345'

const snapshot = {
  locales: [{ sys: { id: 'l1' }, code: 'en-US', default: true }],
  contentTypes: [
    { sys: { id: 'page' }, name: 'Page', fields: [{ id: 'title' }] },
  ],
  editorInterfaces: [],
  entries: [],
  assets: [],
  tags: [],
} as unknown as Snapshot

/**
 * A fake Contentful: the content types it is given (by id, then field ids), no entries, and 400 for anything else; with
 * no space at all, 404 for everything.
 */
function fakeContentful(contentTypes: Record<string, string[]> | 'no space') {
  const requests: string[] = []
  const server = createServer((request, response) => {
    requests.push(`${request.method} ${request.url}`)
    response.setHeader('content-type', 'application/json')
    const path = request.url?.split('?')[0] ?? ''
    if (contentTypes === 'no space') {
      response.statusCode = 404
      return response.end(
        JSON.stringify({
          sys: { type: 'Error', id: 'NotFound' },
          message: 'The resource could not be found.',
        })
      )
    }
    // as Contentful answers it
    if (path.endsWith('/assets') && request.url?.includes('contentType')) {
      response.statusCode = 400
      return response.end(
        JSON.stringify({ sys: { type: 'Error', id: 'InvalidQuery' } })
      )
    }
    if (request.method === 'GET' && path.endsWith('/content_types')) {
      const items = Object.entries(contentTypes).map(([id, fields]) => ({
        sys: { id },
        fields: fields.map((field) => ({ id: field })),
      }))
      return response.end(JSON.stringify({ items, total: items.length }))
    }
    if (
      request.method === 'GET' &&
      (path.endsWith('/entries') || path.endsWith('/assets'))
    ) {
      return response.end(JSON.stringify({ items: [], total: 0 }))
    }
    response.statusCode = 400
    response.end(
      JSON.stringify({
        sys: { type: 'Error', id: 'BadRequest' },
        message: 'no',
      })
    )
  })
  return { server, requests }
}

async function listen(server: Server): Promise<Target> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    spaceId: 'space',
    environmentId: 'master',
    managementToken: TOKEN,
    client: { host: `127.0.0.1:${port}`, insecure: true, retryLimit: 0 },
  }
}

describe('against Contentful', () => {
  const quiet = { log: () => {} }

  describe('a space with foreign content', () => {
    const fake = fakeContentful({ page: ['title'], blogPost: ['title'] })
    let target: Target
    before(async () => (target = await listen(fake.server)))
    after(() => fake.server.close())

    it('is only read, never written', async () => {
      const loaded = await loadDemoData(snapshot, {
        ...contentfulSteps(target),
        ...quiet,
      })
      assert.equal(loaded, false)
      assert.ok(fake.requests.length > 0)
      assert.deepEqual(
        fake.requests.filter((line) => !line.startsWith('GET ')),
        []
      )
    })
  })

  describe("a space whose own type has the snapshot's id", () => {
    const fake = fakeContentful({ page: ['title', 'author'] })
    let target: Target
    before(async () => (target = await listen(fake.server)))
    after(() => fake.server.close())

    it('is refused by its fields, and only read', async () => {
      const lines: string[] = []
      const loaded = await loadDemoData(snapshot, {
        ...contentfulSteps(target),
        log: (line) => lines.push(line),
      })
      assert.equal(loaded, false)
      assert.match(lines[0]!, /content type "page" \(fields author\)/)
      assert.deepEqual(
        fake.requests.filter((line) => !line.startsWith('GET ')),
        []
      )
    })
  })

  describe('a space or environment that does not exist', () => {
    const fake = fakeContentful('no space')
    let target: Target
    before(async () => (target = await listen(fake.server)))
    after(() => fake.server.close())

    it('names the variables to check', async () => {
      const error = await contentfulSteps(target)
        .readSpace()
        .then(
          () => undefined,
          (caught: unknown) => caught
        )
      assert.match(
        describeError(error),
        /no such space or environment: check CONTENTFUL_SPACE and CONTENTFUL_ENVIRONMENT/
      )
    })
  })

  describe('an import that fails', () => {
    const fake = fakeContentful({})
    let target: Target
    let cwd: string
    const start = process.cwd()
    before(async () => {
      target = await listen(fake.server)
      cwd = mkdtempSync(join(tmpdir(), 'contentful-demo-'))
      process.chdir(cwd)
    })
    after(() => {
      process.chdir(start)
      rmSync(cwd, { recursive: true, force: true })
      fake.server.close()
    })

    it('writes no file, so the token is in none, and names no request', async () => {
      const log = console.log
      console.log = () => {}
      let error: unknown
      try {
        await contentfulSteps(target).importSnapshot(snapshot)
      } catch (caught) {
        error = caught
      } finally {
        console.log = log
      }
      assert.ok(error, 'the import fails')
      assert.deepEqual(readdirSync(cwd), [])
      assert.doesNotMatch(describeError(error), /12345|Bearer|headers/)
    })
  })

  describe("the import tool's errors", () => {
    const logged = (...messages: string[]) => ({
      errors: messages.map((message) => ({ error: new Error(message) })),
    })
    const releases =
      'Skipping releases import: Timeline (Releases) is not enabled for this organization'

    it('pass when only a feature the plan lacks was skipped', () => {
      assert.equal(onlyNotEnabled(logged(releases)), true)
    })

    it('fail with any other error', () => {
      assert.equal(onlyNotEnabled(logged(releases, 'UnresolvedLinks')), false)
      assert.equal(onlyNotEnabled(logged()), false)
      assert.equal(onlyNotEnabled(new Error(releases)), false)
    })
  })
})
