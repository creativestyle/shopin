import type { BotProtectedAction } from '@core/contracts/auth/bot-protection'
import type { PortServices } from '../index'

/** A bot protection port's services, and how to solve its vendor's challenge. */
export interface BotProtectionContractTarget {
  services: PortServices['bot-protection']
  /** A fresh token for the action, as the vendor's widget gives it, never verified before */
  issue(action: BotProtectedAction): Promise<string>
  /** A token too old to accept; without it (a vendor whose tokens cannot be aged) that check is not run */
  issueExpired?(action: BotProtectedAction): Promise<string>
  /** The mock only: it has no challenge, so a request without a token passes */
  passesWithoutToken?: boolean
  /** The vendor does not promise that one of two simultaneous uses is refused (Turnstile); that check is not run */
  allowsSimultaneousReuse?: boolean
}

/**
 * The bot protection contract: a token passes once, for the action it was issued for, while fresh; a forged one and
 * none are refused. Returns the problems; none when the port holds.
 */
export async function botProtectionContract({
  services: { botProtectionService: port },
  issue,
  issueExpired,
  passesWithoutToken = false,
  allowsSimultaneousReuse,
}: BotProtectionContractTarget): Promise<string[]> {
  const problems: string[] = []
  const check = async (
    name: string,
    expected: boolean,
    verify: () => Promise<boolean>
  ) => {
    try {
      if ((await verify()) !== expected) {
        problems.push(`${name}: ${expected ? 'refused' : 'accepted'}`)
      }
    } catch (error) {
      problems.push(
        `${name}: ${error instanceof Error ? error.message : String(error)}`
      )
    }
  }

  const token = await issue('register')
  await check('a fresh token', true, () => port.verify(token, 'register'))
  await check('a token used before', false, () =>
    port.verify(token, 'register')
  )
  await check('a token of another action', false, async () =>
    port.verify(await issue('forgot_password'), 'register')
  )
  await check('a forged token', false, () =>
    port.verify('contract-forged-token', 'register')
  )
  await check('no token', passesWithoutToken, () =>
    port.verify(undefined, 'register')
  )
  if (issueExpired) {
    await check('an expired token', false, async () =>
      port.verify(await issueExpired('register'), 'register')
    )
  }
  if (!allowsSimultaneousReuse) {
    await check('both of two simultaneous uses of a token', false, async () => {
      const shared = await issue('login')
      const uses = [port.verify(shared, 'login'), port.verify(shared, 'login')]
      return (await Promise.all(uses)).every(Boolean)
    })
  }
  return problems
}
