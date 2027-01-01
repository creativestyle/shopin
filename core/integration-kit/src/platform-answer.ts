/** What `parseAnswer` needs of a schema (a Zod schema has it), so the kit depends on no validation library. */
interface AnswerSchema<T> {
  safeParse(answer: unknown):
    | { success: true; data: T }
    | {
        success: false
        error: { issues: { path: PropertyKey[]; code?: string }[] }
      }
}

/** A key of the answer can be data (a facet's value): only a plain word is named, anything else is `*` */
const pathPart = (part: PropertyKey) =>
  typeof part === 'number' || /^[a-z_]\w{0,63}$/i.test(String(part))
    ? String(part)
    : '*'

/**
 * A platform's answer that does not match its schema: the BFF answers 502. `code`, which the log line carries, is the
 * call, the path of the first wrong field and what is wrong, e.g.
 * `vendor search.results hits.0.price invalid_type`; never a value from the answer.
 */
export class PlatformAnswerError extends Error {
  constructor(readonly code: string) {
    super(code)
    this.name = 'PlatformAnswerError'
  }
}

/**
 * The platform's answer as its schema reads it. `call` is a fixed text naming the vendor and the call. Only for what a
 * platform answered: a request or an action our own code built is no platform failure, so its `parse` stays.
 */
export function parseAnswer<T>(
  call: string,
  schema: AnswerSchema<T>,
  answer: unknown
): T {
  const parsed = schema.safeParse(answer)
  if (parsed.success) {
    return parsed.data
  }
  const [issue] = parsed.error.issues
  const path = issue?.path.map(pathPart).join('.') || '(whole answer)'
  throw new PlatformAnswerError(`${call} ${path} ${issue?.code ?? 'invalid'}`)
}
