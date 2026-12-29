import { BadRequestException, Injectable } from '@nestjs/common'
import {
  EmailMessageSchema,
  ListSubscriptionSchema,
  type EmailMessage,
  type EmailService,
  type ListSubscription,
} from '@core/contracts/email/email'
import { setCapped } from '@integrations/mock-core'

// The pretend provider: messages by id, so one sent again is kept once; subscriptions by address and list
const messages = new Map<string, EmailMessage>()
const subscriptions = new Map<string, ListSubscription>()

const sameAddress = (a: string, b: string) =>
  a.toLowerCase() === b.toLowerCase()

/** The messages sent to an address, oldest first; for tests. */
export const sentTo = (address: string) =>
  [...messages.values()].filter(({ to }) => sameAddress(to, address))

/** The lists an address is on; for tests. */
export const subscriptionsOf = (address: string) =>
  [...subscriptions.values()].filter(({ email }) => sameAddress(email, address))

/** The value, or a 400 naming the invalid fields, never what they hold. */
function valid<T>(
  schema: typeof EmailMessageSchema | typeof ListSubscriptionSchema,
  value: T
): T {
  const { error, data } = schema.safeParse(value)
  if (error) {
    const fields = new Set(error.issues.map(({ path }) => String(path[0])))
    throw new BadRequestException(`Invalid email: ${[...fields].join(', ')}`)
  }
  return data as T
}

@Injectable()
export class MockEmailService implements EmailService {
  async sendMessage(message: EmailMessage): Promise<void> {
    const sent = valid(EmailMessageSchema, message)
    if (!messages.has(sent.id)) {
      setCapped(messages, sent.id, sent)
    }
  }

  async subscribeToList(subscription: ListSubscription): Promise<void> {
    const { email, list } = valid(ListSubscriptionSchema, subscription)
    setCapped(subscriptions, `${email.toLowerCase()} ${list}`, { email, list })
  }
}
