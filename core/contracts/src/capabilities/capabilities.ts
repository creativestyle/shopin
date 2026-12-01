import { z } from 'zod'

/**
 * `GET /bff/capabilities`: per category the provider serving this request, the categories none serves (with a
 * fixed short reason, "not configured" for one the shop leaves out), and the integrations behind another that
 * cannot serve (with their reason).
 */
export const CapabilitiesResponseSchema = z.object({
  providers: z.record(z.string(), z.string()),
  unavailable: z.record(z.string(), z.string()),
  unavailableProviders: z.record(z.string(), z.record(z.string(), z.string())),
})

export type CapabilitiesResponse = z.infer<typeof CapabilitiesResponseSchema>
