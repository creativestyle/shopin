import { z } from 'zod'

export const ForgotPasswordRequestSchema = z.object({
  email: z.email('account.forgotPassword.errors.emailInvalid'),
})

export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequestSchema>

export const ForgotPasswordResponseSchema = z.object({
  success: z.boolean(),
  statusCode: z.number().optional(),
  message: z.string().optional(),
})

export type ForgotPasswordResponse = z.infer<
  typeof ForgotPasswordResponseSchema
>
