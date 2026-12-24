import { z } from 'zod'

/** A social provider the auth integration offers (`SocialSignInService`): the storefront shows it as it is declared. */
export const SocialProviderSchema = z.object({
  // In the BFF's routes: /bff/auth/social/<id>/…
  id: z.string().regex(/^[a-z0-9-]+$/),
  // Shown as "Continue with <name>"
  name: z.string().min(1),
  // The provider's mark: an image URL, or a data: URL
  logo: z.string().min(1).optional(),
})

export type SocialProvider = z.infer<typeof SocialProviderSchema>

/** The provider's page to send the shopper to: absolute, or a path relative to the BFF's own URL. */
export const SocialSignInStartResponseSchema = z.object({
  url: z.string().min(1),
})

export type SocialSignInStartResponse = z.infer<
  typeof SocialSignInStartResponseSchema
>

/** The provider's answer: the query it sent the shopper back to the storefront with. */
export const SocialSignInCompleteRequestSchema = z.object({
  params: z.record(z.string(), z.string()),
})

export type SocialSignInCompleteRequest = z.infer<
  typeof SocialSignInCompleteRequestSchema
>
