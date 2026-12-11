/**
 * @jest-environment node
 */
import { logger } from '@/lib/logger'
import { register } from '../instrumentation'

jest.mock('@/lib/logger', () => ({ logger: { fatal: jest.fn() } }))

const original = { ...process.env }

describe('instrumentation register', () => {
  let exit: jest.SpyInstance

  beforeEach(() => {
    exit = jest
      .spyOn(process, 'exit')
      .mockImplementation(() => undefined as never)
    process.env.NEXT_RUNTIME = 'nodejs'
  })

  afterEach(() => {
    exit.mockRestore()
    jest.mocked(logger.fatal).mockClear()
    process.env = { ...original }
  })

  it('exits with 1 on an invalid SITE_URLS, naming the entry', async () => {
    process.env.SITE_URLS = 'not a url'
    await register()
    expect(logger.fatal).toHaveBeenCalledWith(
      'SITE_URLS entry "not a url" is not an absolute URL'
    )
    expect(exit).toHaveBeenCalledWith(1)
  })

  it('does not exit on a valid SITE_URLS', async () => {
    process.env.SITE_URLS = 'https://shop.example'
    await register()
    expect(exit).not.toHaveBeenCalled()
  })
})
