import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Logger,
  NotFoundException,
  Post,
  ServiceUnavailableException,
} from '@nestjs/common'
import { z } from 'zod'
import type { PortErrorKind } from '@core/integration-kit'
import { classifyCommercetoolsError } from '@integrations/commercetools-core'
import { BestSelling } from '../config/best-selling'

/** The messages that announce a new order */
const ORDER_CREATIONS = [
  'OrderCreated',
  'OrderImported',
  'OrderCreatedFromRecurringOrder',
]

/** A Subscription's order notification (platform format): a message, or a change of a `changes` subscription */
const NotificationSchema = z.object({
  notificationType: z.enum([
    'Message',
    'ResourceCreated',
    'ResourceUpdated',
    'ResourceDeleted',
  ]),
  resource: z.object({ typeId: z.literal('order'), id: z.guid() }),
  type: z.string().optional(),
  // A message too large for the queue names its type here instead
  payloadNotIncluded: z.object({ payloadType: z.string() }).optional(),
})

/** Google Pub/Sub's push envelope: the notification, base64-encoded */
const PubSubPushSchema = z.object({ message: z.object({ data: z.string() }) })

function decoded(data: string): unknown {
  try {
    return JSON.parse(Buffer.from(data, 'base64').toString('utf8'))
  } catch {
    return undefined
  }
}

/** An order notification, as posted or in a Pub/Sub envelope, with the order it creates; undefined for another body */
export function readNotification(
  body: unknown
): { createdOrderId?: string } | undefined {
  const pushed = PubSubPushSchema.safeParse(body)
  const notification = NotificationSchema.safeParse(
    pushed.success ? decoded(pushed.data.message.data) : body
  )
  if (!notification.success) {
    return undefined
  }
  const { notificationType, type, payloadNotIncluded, resource } =
    notification.data
  const created =
    notificationType === 'ResourceCreated' ||
    (notificationType === 'Message' &&
      ORDER_CREATIONS.includes(type ?? payloadNotIncluded?.payloadType ?? ''))
  return created ? { createdOrderId: resource.id } : {}
}

/** commercetools failures a later delivery may get past */
const TRANSIENT = new Set<PortErrorKind>([
  'unavailable',
  'rate-limited',
  'timeout',
  'bad-gateway',
  'conflict',
])

/** How often at most a body that is no order notification is logged */
const WARN_EVERY_MS = 10 * 60_000

/** The Subscription's order notifications, as its queue posts them: 204 unless a later delivery may succeed (README) */
@Controller('commercetools-commerce/order-messages')
export class OrderMessagesController {
  private readonly logger = new Logger(OrderMessagesController.name)
  private warnedAt = -Infinity

  constructor(private readonly bestSelling: BestSelling) {}

  @Post()
  @HttpCode(HttpStatus.NO_CONTENT)
  async receive(@Body() body: unknown): Promise<void> {
    const { counter } = this.bestSelling
    if (!counter) {
      throw new NotFoundException()
    }
    const notification = readNotification(body)
    if (!notification) {
      this.warnOfUnknownBody()
      return
    }
    const orderId = notification.createdOrderId
    if (!orderId) {
      return
    }
    try {
      await counter.count(orderId)
    } catch (error) {
      const kind = classifyCommercetoolsError(error)
      if (kind && TRANSIENT.has(kind)) {
        throw new ServiceUnavailableException('The order is not counted yet', {
          cause: error,
        })
      }
      this.logger.error(
        { orderId, error },
        'Order message not counted: the next reconciliation counts the order'
      )
    }
  }

  /** A misconfigured queue shows in the log; junk posted to the route cannot flood it */
  private warnOfUnknownBody() {
    const now = Date.now()
    if (now - this.warnedAt >= WARN_EVERY_MS) {
      this.warnedAt = now
      this.logger.warn(
        "A post to the order messages route is no commercetools order notification: check the queue's setup (README: Best-selling sort)"
      )
    }
  }
}
