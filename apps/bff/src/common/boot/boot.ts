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

/**
 * Runs `load` (the ports, which read their variables) and stops the boot once, listing every problem of the
 * core's variables and of the integrations' together. A problem that is not about configuration is thrown as it is.
 */
export function bootable<T>(load: () => T): T {
  const problems = coreEnvProblems()
  let loaded: T | undefined
  try {
    loaded = load()
  } catch (error) {
    if (!isConfigProblem(error)) {
      throw error
    }
    problems.push((error as Error).message.replace(/^shopin\.config: /, ''))
  }
  if (problems.length) {
    throw new Error(cannotStart(problems))
  }
  return loaded as T
}

/** A boot error about the shop config or the environment (shown without a stack), not a bug. */
const isConfigProblem = (error: unknown): boolean =>
  error instanceof Error && /^(shopin\.config|BFF):/.test(error.message)

/** How a boot problem is shown: one line per problem, then where the variables are documented. */
const cannotStart = (problems: string[]): string =>
  `BFF: cannot start:\n${problems.map((p) => `  - ${p.replace(/\n/g, '\n  ')}`).join('\n')}\n${BOOT_HINT}`

/**
 * What the BFF prints when it cannot start: a configuration or environment problem as its plain message (no Node
 * stack; the person who reads it edits .env or shopin.config.ts, not the code). While the ports are built
 * (`building`), a plain `Error` an integration throws (a locale without a store key) is such a
 * problem too; a `TypeError` or Nest's own errors stay bugs. Undefined for any other error.
 */
export function plainBootError(
  error: unknown,
  building = false
): string | undefined {
  if (isConfigProblem(error)) {
    return (error as Error).message
  }
  const integrationProblem =
    building &&
    error instanceof Error &&
    Object.getPrototypeOf(error) === Error.prototype
  return integrationProblem ? cannotStart([error.message]) : undefined
}
