import { z } from 'zod'
import { EmailSchema } from '../core/email'

export const ForgotPasswordRequestSchema = z.object({
  email: EmailSchema,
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
