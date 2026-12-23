import { z } from 'zod'

/** One email to send: what it says is the template's, named by `templateId` and filled with `data`. */
export const EmailMessageSchema = z.object({
  /** Made once by the caller, when the event happens: the same id is the same message, so a retry sends it once */
  id: z.string().min(1),
  to: z.email(),
  /** The language to write in, a configured tag such as `de-DE` */
  locale: z.string().min(1),
  templateId: z.string().min(1),
  /** The template's values. They may hold a token (a reset link): never log them */
  data: z.record(z.string(), z.json()),
})

export type EmailMessage = z.infer<typeof EmailMessageSchema>

/** An address for one of the provider's lists, e.g. the newsletter. */
export const ListSubscriptionSchema = z.object({
  email: z.email(),
  list: z.string().min(1),
})

export type ListSubscription = z.infer<typeof ListSubscriptionSchema>

/**
 * The email port's service. An invalid message or subscription is refused with a 400 and nothing is sent. No error
 * text and no log line holds an address or a value of `data`.
 */
export interface EmailService {
  /**
   * Resolves once the provider accepted the message, which is not yet delivery. The integration does not retry: on a
   * 502, 503 or 504 the caller may, with the same `id`, and the message still goes out once.
   * Over SMTP "once" cannot be promised when the process dies between the delivery and the server's answer.
   */
  sendMessage(message: EmailMessage): Promise<void>
  /**
   * Hands an address to the provider, which sends the confirmation (double opt-in) and keeps the list; the same
   * subscription again changes nothing. An integration that keeps no lists leaves the member out.
   */
  subscribeToList?(subscription: ListSubscription): Promise<void>
}
