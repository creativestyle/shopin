import assert from 'node:assert/strict'
import { it } from 'node:test'
import type {
  EmailMessage,
  ListSubscription,
} from '@core/contracts/email/email'
import type { PortServices } from '@core/integration-kit'
import {
  emailContract,
  type EmailContractTarget,
} from '@core/integration-kit/testing'
import { MockEmailService, sentTo, subscriptionsOf } from '..'

type Email = Required<PortServices['email']['emailService']>

/** The suite on the mock, a part of it replaced: `real` is the mock itself. */
function contract(
  sabotage: (real: Email) => Partial<Email> = () => ({}),
  reads: Partial<EmailContractTarget> = {}
) {
  const real = new MockEmailService()
  const emailService: Email = {
    sendMessage: (message) => real.sendMessage(message),
    subscribeToList: (subscription) => real.subscribeToList(subscription),
    ...sabotage(real),
  }
  return emailContract({
    services: { emailService },
    sent: async (to) => sentTo(to),
    subscriptions: async (email) => subscriptionsOf(email),
    ...reads,
  })
}

it('holds the email contract', async () => {
  assert.deepEqual(await contract(), [])
})

it('keeps a message as sent, found by its address in any case', async () => {
  const message: EmailMessage = {
    id: 'order-1',
    to: 'Ada@example.com',
    locale: 'en-US',
    templateId: 'order-placed',
    data: { orderNumber: '1001' },
  }
  await new MockEmailService().sendMessage(message)
  assert.deepEqual(sentTo('ada@example.com'), [message])
})

const send =
  (sendMessage: (m: EmailMessage, real: Email) => Promise<void>) =>
  (real: Email) => ({ sendMessage: (m: EmailMessage) => sendMessage(m, real) })
const refuseWith = (text: (m: EmailMessage) => string) =>
  send((m, real) =>
    real.sendMessage(m).catch(() => {
      throw Object.assign(new Error(text(m)), { statusCode: 400 })
    })
  )
const NO_LISTS = () => ({ subscribeToList: undefined })
let copies = 0
const refused: ListSubscription[] = []

// The suite itself: a port that does nothing, or the wrong thing, is named
const sabotages: [string, string, ...Parameters<typeof contract>][] = [
  ['sends nothing', 'sendMessage: did not arrive once', send(async () => {})],
  [
    'sends every call',
    'sendMessage with an id sent before: 2 ids, 4 messages',
    send((m, real) => real.sendMessage({ ...m, id: `${m.id}-${copies++}` })),
  ],
  [
    'writes in another language',
    'sendMessage: locale is not what was sent',
    send((m, real) => real.sendMessage({ ...m, locale: 'en-US' })),
  ],
  [
    'accepts any recipient',
    'sendMessage to no address: not refused with a 4xx',
    send((m, real) => real.sendMessage(m).catch(() => {})),
  ],
  [
    'sends to the address before an added header',
    'sendMessage to an added header: refused, but sent',
    send(async (m, real) => {
      await real.sendMessage({ ...m, to: m.to.split('\r\n')[0]! })
      await real.sendMessage(m)
    }),
  ],
  [
    'names the address in its error',
    'sendMessage to no address: the error repeats an address or a value',
    refuseWith(({ to }) => to),
  ],
  [
    'names a value of the data in its error',
    'sendMessage to no address: the error repeats an address or a value',
    refuseWith(({ data }) => String(data.link)),
  ],
  [
    'keeps no subscription',
    'subscribeToList: recorded on [], not once on each of 2 lists',
    () => ({ subscribeToList: async () => {} }),
  ],
  [
    'records every subscription',
    'subscribeToList: recorded on [contract,contract,contract-2,contract-2], not once on each of 2 lists',
    undefined,
    {
      subscriptions: async (to) => [
        ...subscriptionsOf(to),
        ...subscriptionsOf(to),
      ],
    },
  ],
  [
    'subscribes any address',
    'subscribeToList: not refused with a 4xx',
    (real) => ({
      subscribeToList: (s) => real.subscribeToList(s).catch(() => {}),
    }),
  ],
  [
    'records a subscription, then refuses it',
    'subscribeToList: refused, but recorded',
    (real) => ({
      subscribeToList: (s) =>
        real.subscribeToList(s).catch((error) => {
          refused.push(s)
          throw error
        }),
    }),
    {
      subscriptions: async (to) => [
        ...subscriptionsOf(to),
        ...refused.filter(({ email }) => email === to),
      ],
    },
  ],
  [
    'lacks the lists its target reads',
    'subscribeToList: missing, but the target reads subscriptions',
    NO_LISTS,
  ],
  [
    'has lists its target does not read',
    'subscribeToList: present, but the target reads no subscriptions',
    undefined,
    { subscriptions: undefined },
  ],
]
for (const [label, problem, ...args] of sabotages) {
  it(`names an email port that ${label}`, async () => {
    const problems = await contract(...args)
    assert.ok(problems.includes(problem), problems.join('\n'))
  })
}

it('holds for an integration that names the message id in its error', async () => {
  assert.deepEqual(await contract(refuseWith(({ id }) => id)), [])
})

it('holds for an integration that keeps no lists', async () => {
  assert.deepEqual(await contract(NO_LISTS, { subscriptions: undefined }), [])
})
