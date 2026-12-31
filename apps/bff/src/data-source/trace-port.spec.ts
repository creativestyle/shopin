import { channel } from 'node:diagnostics_channel'
import { createServer, get, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { ServiceUnavailableException } from '@nestjs/common'
import { diag, SpanStatusCode, trace } from '@opentelemetry/api'
import { startTracing } from '@core/logger-config/tracing'
import type { ResolvedIntegrations } from '../shop/shop'
import { portError } from './port-errors'

const TRACES = 'OTEL_EXPORTER_OTLP_TRACES_ENDPOINT'
const CHANNELS = [
  'undici:request:create',
  'undici:request:headers',
  'http.client.request.start',
  'http.client.response.finish',
]

interface Exported {
  name: string
  status: { code: number }
  attributes: Record<string, unknown>
  events: { attributes: Record<string, unknown> }[]
}
const mockExported: Exported[] = []
// In memory: the real exporter loads its HTTP client with a dynamic import, which Jest refuses
jest.mock('@opentelemetry/exporter-trace-otlp-http', () => ({
  OTLPTraceExporter: class {
    export(spans: Exported[], done: (result: { code: number }) => void) {
      mockExported.push(
        ...spans.map(({ name, status, attributes, events }) => ({
          name,
          status,
          attributes,
          events,
        }))
      )
      done({ code: 0 })
    }
    shutdown = async () => {}
  },
}))

/** The module as a start with (or without) an endpoint loads it: tracing is fixed when it loads. */
function load(endpoint?: string) {
  delete process.env[TRACES]
  if (endpoint) {
    process.env[TRACES] = endpoint
  }
  let loaded!: typeof import('./trace-port') &
    typeof import('./data-source.factory')
  jest.isolateModules(() => {
    loaded = {
      ...jest.requireActual('./trace-port'),
      ...jest.requireActual('./data-source.factory'),
    }
  })
  return loaded
}

const listen = async (server: Server) => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

/** What a request is handed for a shop's own category `reviews`, through the factory. */
const ownPort = (
  { DataSourceFactory }: ReturnType<typeof load>,
  port: unknown
) => {
  const acme = {
    id: 'acme',
    integration: { descriptor: { category: 'reviews' } },
  }
  const integrations = {
    all: [acme],
    shop: { own: { reviews: ['acme'] } },
  } as unknown as ResolvedIntegrations
  return new DataSourceFactory(
    integrations,
    new Map([[acme as never, port]]),
    {} as never
  ).own<{ list: (term?: string) => unknown }>('reviews' as never)
}

describe('without an endpoint', () => {
  it('hands out the port itself and listens to no platform call', () => {
    const off = load()
    const port = { getServices: () => ({}) }

    expect(off.tracePort(port, 'commerce', 'acme')).toBe(port)
    expect(ownPort(off, port)).toBe(port)
    expect(CHANNELS.filter((name) => channel(name).hasSubscribers)).toEqual([])
  })
})

describe('with an endpoint', () => {
  // Answers with the statuses its path lists, one per call: /429,200
  const calls = new Map<string, number>()
  const platform = createServer((req, res) => {
    const call = calls.get(req.url!) ?? 0
    calls.set(req.url!, call + 1)
    res.writeHead(Number(req.url!.slice(1).split(',')[call])).end()
  })
  let on: ReturnType<typeof load>
  let platformUrl: string
  let shutdown: (() => Promise<void>) | undefined

  beforeAll(async () => {
    platformUrl = await listen(platform)
    on = load('http://collector.invalid')
    shutdown = startTracing('test')
  })
  beforeEach(() => {
    mockExported.length = 0
    calls.clear()
  })
  afterAll(async () => {
    await shutdown?.()
    delete process.env[TRACES]
    platform.close()
  })

  const traced = <S extends object>(service: S) =>
    on
      .tracePort(
        { getServices: () => ({ productService: service }) },
        'commerce',
        'acme'
      )
      .getServices().productService

  async function exported(): Promise<Exported[]> {
    const provider = trace.getTracerProvider() as unknown as {
      getDelegate(): { forceFlush(): Promise<void> }
    }
    await provider.getDelegate().forceFlush()
    return mockExported
  }

  const answer = { name: 'shirt' }
  const failure = new Error('failed for jane@example.com')
  /** What came of a call, by how it came: only a promise resolves or rejects. */
  const outcomeOf = async (call: () => unknown): Promise<object> => {
    try {
      const returned = call()
      return returned instanceof Promise
        ? await returned.then(
            (resolves: unknown) => ({ resolves }),
            (rejects: unknown) => ({ rejects })
          )
        : { returns: returned }
    } catch (throws) {
      return { throws }
    }
  }
  it.each<[string, () => unknown, Error | undefined]>([
    ['resolves', () => Promise.resolve(answer), undefined],
    ['returns', () => answer, undefined],
    ['rejects', () => Promise.reject(failure), failure],
    [
      'throws',
      () => {
        throw failure
      },
      failure,
    ],
  ])(
    'a method that %s still does, with the same value, called once, as one span',
    async (how, method, error) => {
      const service = { getProduct: jest.fn<unknown, [string]>(method) }

      const outcome = await outcomeOf(() =>
        traced(service).getProduct('red shoes')
      )

      expect(Object.keys(outcome)).toEqual([how])
      expect(Object.values(outcome)[0]).toBe(error ?? answer)
      expect(service.getProduct.mock.calls).toEqual([['red shoes']])
      expect(service.getProduct.mock.contexts[0]).toBe(service)
      const [span, ...others] = await exported()
      expect(others).toEqual([])
      expect(span!.name).toBe('commerce acme productService.getProduct')
      expect(span!.attributes).toEqual({
        'shopin.category': 'commerce',
        'shopin.integration': 'acme',
        ...(error && { 'error.type': 'Error' }),
      })
      expect(span!.status.code).toBe(
        error ? SpanStatusCode.ERROR : SpanStatusCode.UNSET
      )
      // Neither what was asked for nor what the error says
      expect(JSON.stringify(mockExported)).not.toMatch(
        /red shoes|jane|failed for/
      )
    }
  )

  it('an error that cannot be read reaches the caller unchanged', async () => {
    const unreadable = Object.defineProperty({}, 'cause', {
      get: () => {
        throw new Error('unreadable')
      },
    })
    const { getProduct } = traced({
      getProduct: () => Promise.reject(unreadable as Error),
    })

    await expect(getProduct()).rejects.toBe(unreadable)
    expect(await exported()).toHaveLength(1)
  })

  const viaHttp = (url: string) =>
    new Promise((resolve, reject) =>
      get(url, (res) => res.resume().on('end', resolve)).on('error', reject)
    )
  it.each([
    ['fetch', fetch as (url: string) => Promise<unknown>],
    ['node:http', viaHttp],
  ])(
    "each call through %s gets its own platform answers' statuses, a retried 429 included",
    async (_name, send) => {
      const service = traced({
        read: async (statuses: string) => {
          for (let left = statuses.split(',').length; left > 0; left--) {
            await send(`${platformUrl}/${statuses}`)
          }
        },
      })

      await Promise.all(['429,200', '200', '404', '503'].map(service.read))

      // The span's last status, then each failure on the way to it
      const answers = (await exported()).map(({ attributes, events }) => [
        attributes['http.response.status_code'],
        ...events.flatMap((event) => Object.values(event.attributes)),
      ])
      expect(answers.map(String).sort()).toEqual([
        '200',
        '200,429',
        '404',
        '503,503',
      ])
    }
  )

  it('an answer that comes after the call has failed is left out without a warning', async () => {
    const warn = jest.spyOn(diag, 'warn')
    let late: Promise<unknown> | undefined
    const { getProduct } = traced({
      getProduct: () => {
        late = fetch(`${platformUrl}/503`)
        return Promise.reject(failure)
      },
    })

    await expect(getProduct()).rejects.toBe(failure)
    await late

    expect((await exported())[0]!.events).toEqual([])
    expect(warn).not.toHaveBeenCalled()
  })

  it("a translated error's span names the BFF's error and the platform's status, an open breaker's no status", async () => {
    const platformError = Object.assign(new Error('jane'), { statusCode: 503 })
    const service = traced({
      failed: () => Promise.reject(portError('unavailable', platformError)),
      refused: () => Promise.reject(new ServiceUnavailableException()),
    })
    await expect(service.failed()).rejects.toThrow()
    await expect(service.refused()).rejects.toThrow()

    const [failed, refused] = (await exported()).map((span) => span.attributes)
    expect(failed).toMatchObject({
      'error.type': 'ServiceUnavailableException',
      'http.response.status_code': 503,
    })
    expect(refused!['error.type']).toBe('ServiceUnavailableException')
    expect(refused).not.toHaveProperty(['http.response.status_code'])
    expect(JSON.stringify(mockExported)).not.toContain('jane')
  })

  it("a shop's own category is traced without code of its own", async () => {
    const port = ownPort(on, { list: () => ['review'] })

    expect(port.list()).toEqual(['review'])
    expect((await exported()).map(({ name }) => name)).toEqual([
      'reviews acme port.list',
    ])
  })
})
