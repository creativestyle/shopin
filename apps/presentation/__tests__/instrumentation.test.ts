/**
 * @jest-environment node
 */
import { register } from '../instrumentation'

const original = { ...process.env }

beforeEach(() => {
  process.env.NEXT_RUNTIME = 'nodejs'
})

afterEach(() => {
  process.env = { ...original }
})

it('stops the server on an invalid SITE_URLS, naming the entry', async () => {
  process.env.SITE_URLS = 'not a url'
  await expect(register()).rejects.toThrow(
    'SITE_URLS entry "not a url" is not an absolute URL'
  )
})

it('stops the server on a maintenance value it cannot read, naming the variable', async () => {
  process.env.MAINTENANCE_MODE = 'yes'
  await expect(register()).rejects.toThrow('MAINTENANCE_MODE')
})

it('starts on valid settings', async () => {
  process.env.SITE_URLS = 'https://shop.example'
  await expect(register()).resolves.toBeUndefined()
})
