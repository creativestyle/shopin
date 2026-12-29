import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { z } from 'zod'
import { EMAIL_INVALID_MESSAGE } from './email'
import { AddressRequestSchema } from '../address/address-base'
import { ForgotPasswordRequestSchema } from '../auth/forgot-password'
import { LoginRequestSchema } from '../auth/login'
import { RegisterRequestSchema } from '../auth/register'
import { ResendVerificationEmailRequestSchema } from '../auth/resend-verification-email'
import { ChangeCustomerEmailRequestSchema } from '../customer/customer'

const EMAIL_SCHEMAS: [string, z.ZodType][] = [
  ['sign-in', LoginRequestSchema],
  ['sign-up', RegisterRequestSchema],
  ['forgot password', ForgotPasswordRequestSchema],
  ['resend verification', ResendVerificationEmailRequestSchema],
  ['change e-mail', ChangeCustomerEmailRequestSchema],
  ['address', AddressRequestSchema],
]

function emailMessages(schema: z.ZodType, email: string) {
  const result = schema.safeParse({ email })
  return (result.error?.issues ?? [])
    .filter((issue) => issue.path[0] === 'email')
    .map((issue) => issue.message)
}

describe('e-mail schemas', () => {
  for (const [form, schema] of EMAIL_SCHEMAS) {
    it(`${form}: rejects an invalid address with the shared message`, () => {
      assert.deepEqual(emailMessages(schema, 'name.example.com'), [
        EMAIL_INVALID_MESSAGE,
      ])
    })

    it(`${form}: accepts a valid address`, () => {
      assert.deepEqual(emailMessages(schema, 'name@example.com'), [])
    })
  }
})
