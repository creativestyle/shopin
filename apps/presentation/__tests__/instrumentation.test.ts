/**
 * @jest-environment node
 */
import { register } from '../instrumentation'

process.env.NEXT_RUNTIME = 'nodejs'

afterAll(() => {
  delete process.env.NEXT_RUNTIME
  delete process.env.MAINTENANCE_MODE
})

it('stops the server on a maintenance value it cannot read, naming the variable', async () => {
  process.env.MAINTENANCE_MODE = 'yes'
  await expect(register()).rejects.toThrow('MAINTENANCE_MODE')
})
