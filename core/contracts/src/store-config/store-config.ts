import { z } from 'zod'
import { ReturnPolicyResponseSchema } from '../order/return'
import { SocialProviderSchema } from '../auth/social-sign-in'

/** What the commerce platform knows of the store. */
export const PlatformStoreConfigSchema = z.object({
  shippingCountries: z.array(z.string().length(2)),
  projectCountries: z.array(z.string().length(2)),
})

export type PlatformStoreConfig = z.infer<typeof PlatformStoreConfigSchema>

export const StoreConfigResponseSchema = PlatformStoreConfigSchema.extend({
  // From the shop config; null while returns are off
  returns: ReturnPolicyResponseSchema.nullable(),
  // From the shop config: false without an auth integration (guests only)
  signIn: z.boolean(),
  // From the auth integration: the social providers sign-in and sign-up offer, none without sign-in
  socialProviders: z.array(SocialProviderSchema),
})

export type StoreConfigResponse = z.infer<typeof StoreConfigResponseSchema>
