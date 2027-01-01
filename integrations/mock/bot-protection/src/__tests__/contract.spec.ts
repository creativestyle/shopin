import assert from 'node:assert/strict'
import { it } from 'node:test'
import type { BotProtectionService } from '@core/contracts/auth/bot-protection'
import {
  botProtectionContract,
  type BotProtectionContractTarget,
} from '@core/integration-kit/testing'
import { MockBotProtectionService, issueToken } from '..'

const TWO_MINUTES = 2 * 60 * 1000

type Verify = BotProtectionService['verify']

const real = new MockBotProtectionService()

/** The suite on the mock, its `verify` or a part of the target replaced. */
const contract = (
  verify: Verify = (token, action) => real.verify(token, action),
  target: Partial<BotProtectionContractTarget> = {}
) =>
  botProtectionContract({
    services: { botProtectionService: { verify } },
    issue: async (action) => issueToken(action),
    issueExpired: async (action) =>
      issueToken(action, Date.now() - TWO_MINUTES),
    passesWithoutToken: true,
    ...target,
  })

it('holds the bot protection contract', async () => {
  assert.deepEqual(await contract(), [])
})

it('accepts a token until just before it expires', async () => {
  const token = issueToken('login', Date.now() - TWO_MINUTES + 5_000)
  assert.equal(await real.verify(token, 'login'), true)
})

/** Accepts once per token, checking nothing else, and only after a pause between the check and the mark. */
const raced = new Set<string>()
const checkThenMark: Verify = async (token, action) => {
  if (!token || raced.has(token)) {
    return !token
  }
  await new Promise((resolve) => setTimeout(resolve, 5))
  raced.add(token)
  return real.verify(token, action).then((ok) => ok || action === 'login')
}

const tokens = new Map<string, boolean>()
/** The mock's first answer to a token, repeated for each later use. */
const remembers: Verify = async (token = '', action) => {
  if (!tokens.has(token)) {
    tokens.set(token, await real.verify(token || undefined, action))
  }
  return tokens.get(token)!
}

// The suite itself: a port that checks too little is named, and only for what it gets wrong
const sabotages: [string, string[], ...Parameters<typeof contract>][] = [
  [
    'passes everything',
    [
      'a token used before: accepted',
      'a token of another action: accepted',
      'a forged token: accepted',
      'an expired token: accepted',
      'both of two simultaneous uses of a token: accepted',
    ],
    async () => true,
  ],
  [
    'refuses every token',
    ['a fresh token: refused'],
    async (token) => token === undefined,
  ],
  ['accepts a token again', ['a token used before: accepted'], remembers],
  [
    'marks a token used too late',
    ['both of two simultaneous uses of a token: accepted'],
    checkThenMark,
  ],
  [
    'passes without a token, as no vendor may',
    ['no token: accepted'],
    undefined,
    { passesWithoutToken: undefined },
  ],
  [
    'fails',
    [
      'a fresh token: vendor down',
      'a token used before: vendor down',
      'a token of another action: vendor down',
      'a forged token: vendor down',
      'no token: vendor down',
      'an expired token: vendor down',
      'both of two simultaneous uses of a token: vendor down',
    ],
    async () => {
      throw new Error('vendor down')
    },
  ],
]
for (const [label, problems, ...args] of sabotages) {
  it(`names a port that ${label}`, async () => {
    assert.deepEqual(await contract(...args), problems)
  })
}

it('does not run the simultaneous check for a vendor that cannot promise it', async () => {
  assert.deepEqual(
    await contract(checkThenMark, { allowsSimultaneousReuse: true }),
    []
  )
})
