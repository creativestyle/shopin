/**
 * @jest-environment node
 */
import { startTracing } from '@core/logger-config/tracing'
import { register } from '../instrumentation'

jest.mock('@core/logger-config/tracing', () => ({ startTracing: jest.fn() }))

process.env.NEXT_RUNTIME = 'nodejs'

afterAll(() => {
  delete process.env.NEXT_RUNTIME
  delete process.env.MAINTENANCE_MODE
})

it('stops the server on a maintenance value it cannot read, naming the variable', async () => {
  process.env.MAINTENANCE_MODE = 'yes'
  await expect(register()).rejects.toThrow('MAINTENANCE_MODE')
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
