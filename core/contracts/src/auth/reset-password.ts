import { z } from 'zod'
import { createPasswordSchema } from '../core/password'
import { AuthTokenErrorSchema } from './token-error'

export const ResetPasswordRequestSchema = z.object({
  tokenValue: z.string(),
  newPassword: createPasswordSchema({
    minLength: 'account.resetPassword.errors.newPasswordMinLength',
    maxLength: 'account.resetPassword.errors.newPasswordMaxLength',
    requiresLetter: 'account.resetPassword.errors.newPasswordRequiresLetter',
  }),
})

export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>

export const ResetPasswordResponseSchema = z.object({
  success: z.boolean(),
  statusCode: z.number().optional(),
  message: AuthTokenErrorSchema.optional(),
})

export type ResetPasswordResponse = z.infer<typeof ResetPasswordResponseSchema>

/**
 * What the auth integration answers the BFF. An outside sign-in names the person (`<provider>|<subject>`), so the BFF
 * can end their sessions; it never reaches the browser.
 */
export type ResetPasswordResult = ResetPasswordResponse & {
  externalId?: string
}
