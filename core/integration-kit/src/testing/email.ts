import type {
  EmailMessage,
  ListSubscription,
} from '@core/contracts/email/email'
import type { PortServices } from '../index'

/** An email port's services, and what its provider holds: read from the provider, never from the port's answers. */
export interface EmailContractTarget {
  services: PortServices['email']
  /**
   * The messages the provider accepted for an address. A provider that shows only the finished email leaves out the
   * fields it cannot read back; the fields given must match.
   */
  sent(to: string): Promise<Partial<EmailMessage>[]>
  /** The provider's subscriptions of an address: given exactly when the integration has `subscribeToList` */
  subscriptions?(email: string): Promise<ListSubscription[]>
}

function expect(holds: boolean, what: string): void {
  if (!holds) {
    throw new Error(what)
  }
}

/**
 * The email contract: a message arrives once however often its id is sent, an invalid recipient is refused with
 * nothing sent and nothing personal in the error, and a list subscription, where the integration has them, is
 * recorded once on each list. Returns the problems; none when the port holds.
 */
export async function emailContract({
  services: { emailService: email },
  sent,
  subscriptions,
}: EmailContractTarget): Promise<string[]> {
  const problems: string[] = []
  // In every address and value below, so an error text that repeats one is seen
  const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  // The ids' own: an error may name the message id
  const idRun = crypto.randomUUID()
  const check = async (name: string, call: () => Promise<void>) => {
    try {
      await call()
    } catch (error) {
      problems.push(
        `${name}: ${error instanceof Error ? error.message : String(error)}`
      )
    }
  }
  const refuses = async (call: () => Promise<void>) => {
    const error = await call().then(
      () => undefined,
      (e: unknown) => e
    )
    // Nest's exceptions, or the platform's own error with its `statusCode`
    const { getStatus, getResponse, statusCode } = (error ?? {}) as {
      getStatus?(): number
      getResponse?(): unknown
      statusCode?: number
    }
    const status = getStatus?.call(error) ?? statusCode ?? 0
    expect(status >= 400 && status < 500, 'not refused with a 4xx')
    const text = `${String(error)} ${JSON.stringify(getResponse?.call(error))}`
    expect(!text.includes(run), 'the error repeats an address or a value')
  }

  const to = `contract-${run}@example.com`
  const message = (id: string): EmailMessage => ({
    id: `${id}-${idRun}`,
    to,
    locale: 'de-DE',
    templateId: 'contract',
    data: { link: `https://shop.example/${run}`, lines: [{ quantity: 2 }] },
  })
  const first = message('first')

  await check('sendMessage', async () => {
    await email.sendMessage(first)
    const [received, ...more] = await sent(to)
    expect(!!received && !more.length, 'did not arrive once')
    for (const [field, value] of Object.entries(received!)) {
      const given = first[field as keyof EmailMessage]
      expect(
        JSON.stringify(value) === JSON.stringify(given),
        `${field} is not what was sent`
      )
    }
  })
  await check('sendMessage with an id sent before', async () => {
    const second = message('second')
    await email.sendMessage(first)
    await Promise.all([email.sendMessage(second), email.sendMessage(second)])
    const count = (await sent(to)).length
    expect(count === 2, `2 ids, ${count} messages`)
  })

  const other = `contract-other-${run}@example.com`
  for (const [name, address] of [
    ['no address', `contract-${run}`],
    ['an added header', `${other}\r\nBcc: contract-bcc-${run}@example.com`],
  ] as const) {
    await check(`sendMessage to ${name}`, async () => {
      await refuses(() =>
        email.sendMessage({ ...message(`refused ${name}`), to: address })
      )
      for (const at of [address, other, `contract-bcc-${run}@example.com`]) {
        expect((await sent(at)).length === 0, 'refused, but sent')
      }
    })
  }

  await check('subscribeToList', async () => {
    expect(
      !!email.subscribeToList === !!subscriptions,
      subscriptions
        ? 'missing, but the target reads subscriptions'
        : 'present, but the target reads no subscriptions'
    )
    if (!email.subscribeToList || !subscriptions) {
      return
    }
    const subscription = { email: to, list: 'contract' }
    const second = { email: to, list: 'contract-2' }
    await email.subscribeToList(subscription)
    await email.subscribeToList(subscription)
    await email.subscribeToList(second)
    const lists = (await subscriptions(to)).map(({ list }) => list).sort()
    expect(
      lists.join() === `${subscription.list},${second.list}`,
      `recorded on [${lists.join()}], not once on each of 2 lists`
    )
    const invalid = { email: `contract-${run}`, list: 'contract' }
    await refuses(async () => email.subscribeToList!(invalid))
    const kept = await subscriptions(invalid.email)
    expect(kept.length === 0, 'refused, but recorded')
  })
  return problems
}
