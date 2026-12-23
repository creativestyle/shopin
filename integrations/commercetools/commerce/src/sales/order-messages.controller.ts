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

/** A Subscription's notification (platform format): a message, or a change of a `changes` subscription */
const NotificationSchema = z.object({
  notificationType: z.enum(['Message', 'ResourceCreated']),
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

/** The id of the order a notification announces as new, as posted or in a Pub/Sub envelope; undefined for any other */
export function createdOrderId(body: unknown): string | undefined {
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
    ORDER_CREATIONS.includes(type ?? payloadNotIncluded?.payloadType ?? '')
  return created ? resource.id : undefined
}

/** commercetools failures a later delivery may get past */
const TRANSIENT = new Set<PortErrorKind>([
  'unavailable',
  'rate-limited',
  'timeout',
  'bad-gateway',
  'conflict',
])

/**
 * The order notifications of the commercetools Subscription, as its queue posts them (see the README). Only the
 * order's id is read; the counter reads the order itself, so a forged one can only count a real order once. 204 for
 * anything it will never count, so the queue does not send it again; 503 when a later delivery may succeed.
 */
@Controller('commercetools-commerce/order-messages')
export class OrderMessagesController {
  private readonly logger = new Logger(OrderMessagesController.name)

  constructor(private readonly bestSelling: BestSelling) {}

  @Post()
  @HttpCode(HttpStatus.NO_CONTENT)
  async receive(@Body() body: unknown): Promise<void> {
    const { counter } = this.bestSelling
    if (!counter) {
      throw new NotFoundException()
    }
    const orderId = createdOrderId(body)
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
}
