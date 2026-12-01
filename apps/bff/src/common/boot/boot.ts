import { ConfigError } from '@core/integration-kit'
import { revocationFile, revocationFileProblem } from '../session/revocations'

const REQUIRED_SECRETS = [
  'JWT_ENCRYPTION_KEY',
  'JWT_SIGNING_KEY',
  'CSRF_TOKEN_ENCRYPTION_KEY',
  'CSRF_TOKEN_SIGNING_KEY',
]

/**
 * Every problem with the core's own variables, one line each: missing secrets and, in production, the revocation
 * file.
 */
export function coreEnvProblems(
  env: Record<string, string | undefined> = process.env
): string[] {
  const problems: string[] = []
  const missing = REQUIRED_SECRETS.filter((name) => !env[name]?.trim())
  if (missing.length) {
    problems.push(
      `missing core secrets: ${missing.join(', ')} (each a base64 32-byte key: openssl rand -base64 32; npm run setup creates local ones in a new .env)`
    )
  }
  try {
    const file = revocationFile(env)
    const unwritable = file && revocationFileProblem(file)
    if (unwritable) {
      problems.push(unwritable)
    }
  } catch (error) {
    problems.push((error as Error).message)
  }
  return problems
}

const BOOT_HINT =
  "The core's variables are in .env.example (npm run setup creates a local .env); each integration's README lists its own (integrations/README.md links them)."

/** The boot stopped: every problem at once, already in the form `plainBootError` prints. */
class CannotStart extends ConfigError {}

/**
 * Runs `load` (the ports, which read their variables) and stops the boot once, listing every problem of the
 * core's variables and of the integrations' together. Any other error is thrown as it is.
 */
export function bootable<T>(load: () => T): T {
  const problems = coreEnvProblems()
  let loaded: T | undefined
  try {
    loaded = load()
  } catch (error) {
    if (!(error instanceof ConfigError)) {
      throw error
    }
    problems.push(error.message.replace(/^shopin\.config: /, ''))
  }
  if (problems.length) {
    throw new CannotStart(cannotStart(problems))
  }
  return loaded as T
}

/** How a boot problem is shown: one line per problem, then where the variables are documented. */
const cannotStart = (problems: string[]): string =>
  `BFF: cannot start:\n${problems.map((p) => `  - ${p.replace(/\n/g, '\n  ')}`).join('\n')}\n${BOOT_HINT}`

/**
 * What the BFF prints when it cannot start: a `ConfigError` (from the shop config, the kit or an integration's
 * port) as its plain message, without a Node stack; the person who reads it edits .env or shopin.config.ts, not the
 * code. Undefined for any other error: a bug keeps its stack.
 */
export function plainBootError(error: unknown): string | undefined {
  if (error instanceof CannotStart) {
    return error.message
  }
  return error instanceof ConfigError ? cannotStart([error.message]) : undefined
}
