/**
 * @jest-environment node
 */
import { startTracing } from '@core/logger-config/tracing'
import { logger } from '@/lib/logger'
import { register } from '../instrumentation'

jest.mock('@core/logger-config/tracing', () => ({ startTracing: jest.fn() }))

const original = { ...process.env }
let exit: jest.SpyInstance
let fatal: jest.SpyInstance

beforeEach(() => {
  process.env.NEXT_RUNTIME = 'nodejs'
  exit = jest
    .spyOn(process, 'exit')
    .mockImplementation(() => undefined as never)
  fatal = jest.spyOn(logger, 'fatal').mockImplementation(() => undefined)
})

afterEach(() => {
  process.env = { ...original }
  jest.restoreAllMocks()
})

it('stops the server on an invalid SITE_URLS, naming the entry', async () => {
  process.env.SITE_URLS = 'not a url'
  await register()
  expect(fatal).toHaveBeenCalledWith(
    expect.stringContaining(
      'SITE_URLS entry "not a url" is not an absolute URL'
    )
  )
  expect(exit).toHaveBeenCalledWith(1)
})

it('stops the server on an invalid FRONTEND_URL without SITE_URLS, naming it', async () => {
  delete process.env.SITE_URLS
  process.env.FRONTEND_URL = 'not a url'
  await register()
  expect(fatal).toHaveBeenCalledWith(
    expect.stringContaining('FRONTEND_URL "not a url" is not an absolute URL')
  )
  expect(exit).toHaveBeenCalledWith(1)
})

it('stops the server on a maintenance value it cannot read, naming the variable', async () => {
  process.env.MAINTENANCE_MODE = 'yes'
  await register()
  expect(fatal).toHaveBeenCalledWith(
    expect.stringContaining('MAINTENANCE_MODE')
  )
  expect(exit).toHaveBeenCalledWith(1)
})

it('stops the server on a BFF_INTERNAL_SECRET no header can carry, without quoting it', async () => {
  process.env.SITE_URLS = 'https://shop.example'
  delete process.env.MAINTENANCE_MODE
  process.env.BFF_INTERNAL_SECRET = 'first-half\nsecond-half'
  await register()
  expect(fatal).toHaveBeenCalledWith(
    expect.stringContaining('BFF_INTERNAL_SECRET')
  )
  expect(fatal).not.toHaveBeenCalledWith(
    expect.stringMatching(/first-half|second-half/)
  )
  expect(exit).toHaveBeenCalledWith(1)
})

it('starts on valid settings', async () => {
  process.env.SITE_URLS = 'https://shop.example'
  await register()
  expect(exit).not.toHaveBeenCalled()
})

it('checks nothing outside the Node runtime', async () => {
  process.env.NEXT_RUNTIME = 'edge'
  process.env.SITE_URLS = 'not a url'
  await register()
  expect(exit).not.toHaveBeenCalled()
})

describe('with tracing on', () => {
  const shutdown = jest.fn().mockResolvedValue(undefined)
  beforeEach(() => {
    delete process.env.MAINTENANCE_MODE
    jest.mocked(startTracing).mockReturnValue(shutdown)
  })

  it('flushes the spans on SIGTERM', async () => {
    const before = process.listeners('SIGTERM')
    await register()
    const added = process
      .listeners('SIGTERM')
      .filter((l) => !before.includes(l))

    expect(added).toHaveLength(1)
    added[0]!('SIGTERM')
    expect(shutdown).toHaveBeenCalledTimes(1)
    process.removeListener('SIGTERM', added[0]!)
  })
})

it('listens for no signal with tracing off', async () => {
  delete process.env.MAINTENANCE_MODE
  jest.mocked(startTracing).mockReturnValue(undefined)
  const before = process.listenerCount('SIGTERM')

  await register()

  expect(process.listenerCount('SIGTERM')).toBe(before)
})
