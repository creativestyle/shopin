/**
 * @jest-environment node
 */
import { randomBytes } from 'node:crypto'
import { hasServerActionsKey } from '../server-actions-key'

const key = (bytes: number) => Buffer.alloc(bytes, 0xfb).toString('base64')

it.each([undefined, ''])(
  'answers false for %p, which Next takes as unset',
  (value) => {
    expect(hasServerActionsKey(value)).toBe(false)
  }
)

it.each([16, 24, 32])('takes a base64 key of %i bytes', (bytes) => {
  expect(hasServerActionsKey(key(bytes))).toBe(true)
  expect(hasServerActionsKey(randomBytes(bytes).toString('base64'))).toBe(true)
})

it.each([
  ['31 bytes', key(31)],
  ['33 bytes', key(33)],
  ['base64url', key(32).replaceAll('+', '-').replaceAll('/', '_')],
  ['hex', Buffer.alloc(32, 0xfb).toString('hex')],
  ['a line break', `${key(32)}\n`],
  ['quotes', `"${key(32)}"`],
])('refuses %s, naming the variable and not the value', (_, value) => {
  let message = ''
  try {
    hasServerActionsKey(value)
  } catch (error) {
    message = (error as Error).message
  }
  expect(message).toContain('NEXT_SERVER_ACTIONS_ENCRYPTION_KEY')
  expect(message).not.toContain(value.slice(0, 8))
})
