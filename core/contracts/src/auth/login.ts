import { z } from 'zod'
import { EmailSchema } from '../core/email'

export const LoginRequestSchema = z.object({
  email: z
    .string()
    .min(1, 'account.signIn.errors.emailRequired')
    .pipe(EmailSchema),
  password: z.string().min(1, 'account.signIn.errors.passwordRequired'),
})

export type LoginRequest = z.infer<typeof LoginRequestSchema>

export const LoginResponseSchema = z.object({
  success: z.boolean(),
  statusCode: z.number().optional(),
  message: z.string().optional(),
})

export type LoginResponse = z.infer<typeof LoginResponseSchema>

export interface TokenFields {
  accessToken: string
  refreshToken: string
  expiresIn: number
}
