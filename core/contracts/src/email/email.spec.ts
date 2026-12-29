import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { EmailMessageSchema, ListSubscriptionSchema } from './email'

const message = {
  id: 'reset-1',
  to: 'ada@example.com',
  locale: 'de-DE',
  templateId: 'password-reset',
  data: { firstName: 'Ada', lines: [{ quantity: 2 }], gift: null },
}

describe('EmailMessageSchema', () => {
  it('keeps a message as given', () => {
    assert.deepEqual(EmailMessageSchema.parse(message), message)
  })

  for (const [name, field, value] of [
    ['no message id', 'id', ''],
    ['no address', 'to', 'ada'],
    [
      'an address that adds a header',
      'to',
      'ada@example.com\r\nBcc: eve@example.com',
    ],
    ['two addresses', 'to', 'ada@example.com, eve@example.com'],
    ['no locale', 'locale', ''],
    ['no template', 'templateId', ''],
    ['data JSON cannot carry', 'data', { sentAt: new Date(0) }],
  ] as const) {
    it(`refuses ${name}, naming the field`, () => {
      const { error } = EmailMessageSchema.safeParse({
        ...message,
        [field]: value,
      })
      assert.equal(error?.issues[0]?.path[0], field)
    })
  }
})

describe('ListSubscriptionSchema', () => {
  it('takes an address and a list, and refuses either missing', () => {
    const subscription = { email: 'ada@example.com', list: 'newsletter' }
    assert.deepEqual(ListSubscriptionSchema.parse(subscription), subscription)
    for (const field of ['email', 'list']) {
      const { error } = ListSubscriptionSchema.safeParse({
        ...subscription,
        [field]: '',
      })
      assert.equal(error?.issues[0]?.path[0], field)
    }
  })
})
