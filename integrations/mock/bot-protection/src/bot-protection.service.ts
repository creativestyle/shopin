import { randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import type {
  BotProtectedAction,
  BotProtectionService,
} from '@core/contracts/auth/bot-protection'
import { setCapped } from '@integrations/mock-core'

const TOKEN_TTL_MS = 2 * 60 * 1000

const issued = new Map<
  string,
  { action: BotProtectedAction; expiresAt: number }
>()

/** A solved challenge, as a vendor's widget would give it; for tests. */
export function issueToken(action: BotProtectedAction, issuedAt = Date.now()) {
  const token = randomUUID()
  setCapped(issued, token, { action, expiresAt: issuedAt + TOKEN_TTL_MS })
  return token
}

@Injectable()
export class MockBotProtectionService implements BotProtectionService {
  async verify(token: string | undefined, action: BotProtectedAction) {
    if (token === undefined) {
      return true
    }
    const known = issued.get(token)
    // Gone with the first try, whatever its result: a token is good for one
    issued.delete(token)
    return known?.action === action && Date.now() < known.expiresAt
  }
}
