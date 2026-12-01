import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common'
import {
  EMAIL_IN_USE_CODE,
  EMAIL_UNCHANGED_CODE,
  INVALID_CURRENT_PASSWORD_CODE,
} from '@core/contracts/customer/customer'
import {
  port,
  type Credentials,
  type Port,
  type SignedIn,
} from '@core/integration-kit'
import { randomBytes, scrypt, scryptSync, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { MOCK_IDENTITY_PASSWORD, MOCK_IDENTITY_USERS } from './fixtures'

// Salted scrypt hashes stored as `salt:hash` (OWASP Password Storage), never the password itself; async at runtime,
// because scrypt is slow on purpose and must not block the BFF's event loop
const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: string,
  keyLength: number
) => Promise<Buffer>
const KEY_LENGTH = 32

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex')
  return `${salt}:${(await scryptAsync(password, salt, KEY_LENGTH)).toString('hex')}`
}

/** Compares in constant time; an unknown account is checked against a dummy hash, so it takes as long. */
async function verifyPassword(
  stored: string | undefined,
  password: string
): Promise<boolean> {
  const [salt, hash] = (stored ?? DUMMY_HASH).split(':')
  const expected = Buffer.from(hash!, 'hex')
  const actual = await scryptAsync(password, salt!, expected.length)
  return timingSafeEqual(expected, actual) && stored !== undefined
}

/** The fixture users' hashes, made once at start (three users). */
function hashSync(password: string): string {
  const salt = randomBytes(16).toString('hex')
  return `${salt}:${scryptSync(password, salt, KEY_LENGTH).toString('hex')}`
}
const DUMMY_HASH = hashSync(randomBytes(16).toString('hex'))

/** Identities and their password hashes by e-mail, kept apart so an identity never carries a password. */
const users = new Map<string, SignedIn>(
  MOCK_IDENTITY_USERS.map((u) => [u.email, { ...u }])
)
/** Exported for the package's tests (they check that only hashes are kept). */
export const passwords = new Map<string, string>(
  MOCK_IDENTITY_USERS.map((u) => [u.email, hashSync(MOCK_IDENTITY_PASSWORD)])
)

type Flows = Required<NonNullable<Port<'auth'>['accountFlows']>>
type AccountFlows = Pick<
  Flows,
  | 'registerService'
  | 'generateEmailTokenService'
  | 'confirmEmailService'
  | 'forgotPasswordService'
  | 'resetPasswordService'
  | 'changePasswordService'
  | 'changeEmailService'
>

const ONE_TIME_TOKEN_TTL_MS = 60 * 60 * 1000
// any caller can ask for a token, so no store may grow without limit: the oldest token goes first
const MAX_TOKENS_PER_STORE = 10_000

/** One-time tokens (e-mail confirmation, password reset) → the e-mail they were issued for. */
const emailTokens = new Map<string, { email: string; expiresAt: number }>()
const passwordTokens = new Map<string, { email: string; expiresAt: number }>()

function issueToken(
  store: Map<string, { email: string; expiresAt: number }>,
  email: string
): string {
  if (store.size >= MAX_TOKENS_PER_STORE) {
    store.delete(store.keys().next().value!)
  }
  const token = randomBytes(24).toString('base64url')
  store.set(token, { email, expiresAt: Date.now() + ONE_TIME_TOKEN_TTL_MS })
  return token
}

/** Redeems a token once: unknown (or its identity gone) → `token_invalid`, past its hour → `token_expired`. */
function redeemToken(
  store: Map<string, { email: string; expiresAt: number }>,
  token: string
): SignedIn | 'token_invalid' | 'token_expired' {
  const entry = store.get(token)
  if (!entry) {
    return 'token_invalid'
  }
  store.delete(token)
  if (entry.expiresAt < Date.now()) {
    return 'token_expired'
  }
  return users.get(entry.email) ?? 'token_invalid'
}

/**
 * A new identity, unverified until its e-mail is confirmed (sign-in links no customer before that). A real IdP
 * would send the verification mail; the mock hands the token to the caller instead.
 */
async function createIdentity(
  request: Credentials & { firstName?: string; lastName?: string }
): Promise<SignedIn> {
  const email = request.email.trim().toLowerCase()
  if (users.has(email)) {
    throw new ConflictException('An account with this e-mail exists')
  }
  const identity: SignedIn = {
    subject: `mock-idp|${email}`,
    email,
    emailVerified: false,
    name:
      [request.firstName, request.lastName].filter(Boolean).join(' ') || email,
  }
  const hash = await hashPassword(request.password)
  // checked again after the await: a sign-up of the same e-mail may have finished meanwhile
  if (users.has(email)) {
    throw new ConflictException('An account with this e-mail exists')
  }
  users.set(email, identity)
  passwords.set(email, hash)
  return identity
}

/** The identity with this subject: an e-mail change moves the identity, its subject stays. */
function bySubject(subject: string): SignedIn | undefined {
  return [...users.values()].find((u) => u.subject === subject)
}

/** My Data's errors, with the codes the storefront shows (as main's mock answered them). */
const accountError = (status: HttpStatus, message: string, code: string) =>
  new HttpException({ statusCode: status, message, code }, status)

/** The signed-in identity, when the current password is right (My Data asks for it before a change). */
async function withCurrentPassword(
  subject: string,
  password: string
): Promise<SignedIn> {
  const identity = bySubject(subject)
  if (!identity) {
    throw new UnauthorizedException('Identity no longer exists')
  }
  if (!(await verifyPassword(passwords.get(identity.email), password))) {
    throw accountError(
      HttpStatus.BAD_REQUEST,
      'Invalid current password',
      INVALID_CURRENT_PASSWORD_CODE
    )
  }
  return identity
}

/**
 * Account flows as the mock commerce ran them before the identity split: sign-up leaves the e-mail unverified (the
 * BFF then asks for the e-mail token the storefront shows); tokens are returned to the caller instead of mailed,
 * live an hour and work once; forgot password answers `success: false` for an unknown e-mail (the BFF answers
 * success either way).
 */
const accountFlows: AccountFlows = {
  registerService: {
    async register(request) {
      await createIdentity(request)
      return { success: true }
    },
  },
  generateEmailTokenService: {
    async generateEmailToken({ email }) {
      const key = email.trim().toLowerCase()
      return {
        emailToken: users.has(key) ? issueToken(emailTokens, key) : undefined,
      }
    },
  },
  confirmEmailService: {
    async confirmEmail({ tokenValue }) {
      const identity = redeemToken(emailTokens, tokenValue)
      if (typeof identity === 'string') {
        return { success: false, statusCode: 400, message: identity }
      }
      identity.emailVerified = true
      return { success: true }
    },
  },
  forgotPasswordService: {
    async forgotPassword({ email }) {
      const key = email.trim().toLowerCase()
      if (!users.has(key)) {
        return { success: false }
      }
      return {
        success: true,
        passwordResetToken: issueToken(passwordTokens, key),
      }
    },
  },
  resetPasswordService: {
    async resetPassword({ tokenValue, newPassword }) {
      const identity = redeemToken(passwordTokens, tokenValue)
      if (typeof identity === 'string') {
        return { success: false, statusCode: 400, message: identity }
      }
      passwords.set(identity.email, await hashPassword(newPassword))
      return { success: true, subject: identity.subject }
    },
  },
  changePasswordService: {
    async changePassword(subject, { currentPassword, newPassword }) {
      const identity = await withCurrentPassword(subject, currentPassword)
      passwords.set(identity.email, await hashPassword(newPassword))
    },
  },
  changeEmailService: {
    async changeEmail(subject, { email, currentPassword }) {
      const identity = await withCurrentPassword(subject, currentPassword)
      const key = email.trim().toLowerCase()
      if (key === identity.email) {
        throw accountError(
          HttpStatus.BAD_REQUEST,
          'Email is unchanged',
          EMAIL_UNCHANGED_CODE
        )
      }
      if (users.has(key)) {
        throw accountError(
          HttpStatus.CONFLICT,
          'Email is already in use',
          EMAIL_IN_USE_CODE
        )
      }
      // the same entry moves to the new key: unverified until confirmed, its password and subject kept
      const password = passwords.get(identity.email)!
      users.delete(identity.email)
      passwords.delete(identity.email)
      identity.email = key
      identity.emailVerified = false
      users.set(key, identity)
      passwords.set(key, password)
    },
  },
}

/** Identity only: returns who signed in, knows nothing about customers, carts or orders. */
@Injectable()
export class MockIdentityProvider implements Port<'auth'> {
  /** Sign-up with e-mail confirmation, forgot, reset and change password, e-mail change, as main's mock ran them. */
  readonly accountFlows = accountFlows

  async signIn({ email, password }: Credentials) {
    const key = email.toLowerCase()
    const identity = users.get(key)
    if (!(await verifyPassword(passwords.get(key), password)) || !identity) {
      throw new UnauthorizedException('Invalid email or password')
    }
    return { identity: { ...identity } }
  }

  /** The port's sign-up (the BFF signs up through `accountFlows.registerService`): the same unverified identity. */
  async signUp(
    request: Parameters<Port<'auth'>['signUp']>[0]
  ): Promise<{ identity: SignedIn }> {
    return { identity: { ...(await createIdentity(request)) } }
  }

  async signOut(): Promise<void> {}

  /** By subject: after an e-mail change the session gets the new address (unverified until confirmed). */
  async refresh(identity: SignedIn): Promise<SignedIn> {
    const user = bySubject(identity.subject)
    if (!user) {
      throw new UnauthorizedException('Identity no longer exists')
    }
    return { ...user }
  }
}

export default port('auth', {
  providers: [MockIdentityProvider],
  inject: [MockIdentityProvider],
  useFactory: (identity: MockIdentityProvider) => identity,
})
