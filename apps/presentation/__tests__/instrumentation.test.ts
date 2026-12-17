/**
 * @jest-environment node
 */
import { logger } from '@/lib/logger'
import { register } from '../instrumentation'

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

it('stops the server on a maintenance value it cannot read, naming the variable', async () => {
  process.env.MAINTENANCE_MODE = 'yes'
  await register()
  expect(fatal).toHaveBeenCalledWith(
    expect.stringContaining('MAINTENANCE_MODE')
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
