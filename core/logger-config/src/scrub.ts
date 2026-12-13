import { REDACT_CENSOR } from "./constants";

// Keys of secrets and personal data, compared lower-case without `-` and `_`: by ending, then whole
const SENSITIVE_ENDINGS =
  /(passw(or)?ds?|pwd|tokens?|tokenvalue|secrets?|apikeys?|(signing|encryption|private)key|emails?|phones?|phonenumbers?|address(es)?)$/;
const SENSITIVE_KEYS = new Set(
  "authorization proxyauthorization cookie cookies setcookie firstname lastname middlename fullname salutation dateofbirth mobile fax streetname streetnumber additionalstreetinfo additionaladdressinfo building apartment postalcode pobox city company department ip clientip remoteip xforwardedfor xrealip forwarded useragent".split(
    " ",
  ),
);
// Bounded (RFC 5321 lengths), so a long string without spaces costs linear time, not quadratic
const EMAIL =
  /[^\s@"'<>()[\]{},;:/?&=]{1,64}@[^\s@"'<>()[\]{},;:]{1,255}\.[a-z]{2,24}/gi;
// Credentials inside free text: Bearer/Basic values, JWTs, `token=`-style assignments (URLs, form bodies)
const TOKEN =
  /\b(?:bearer|basic)\s+[\w.~+/-]+=*|\beyJ[\w-]+\.[\w-]+\.[\w-]*|\b(?:[a-z]+_)?(?:token|password|secret|api_?key)=[^\s&"']+/gi;
const MAX_DEPTH = 10;

const isSensitiveKey = (key: string) => {
  const normalized = key.toLowerCase().replace(/[-_]/g, "");
  return SENSITIVE_KEYS.has(normalized) || SENSITIVE_ENDINGS.test(normalized);
};

const asString = (value: unknown) =>
  typeof value === "string" ? value : undefined;

/**
 * An error as its safe fields only: the upstream status and a code. The code is the error's own string code, else
 * the first string code in a platform answer's `body.errors`, else the error's name. A non-object is censored.
 */
function safeError(error: unknown) {
  if (!(error instanceof Object)) {
    return REDACT_CENSOR;
  }
  const { statusCode, status, code, name, body } = error as Record<
    string,
    unknown
  >;
  const safeStatus = typeof statusCode === "number" ? statusCode : status;
  const errors = (body as { errors?: { code?: unknown }[] } | undefined)
    ?.errors;
  const safeCode =
    asString(code) ??
    (Array.isArray(errors) ? asString(errors[0]?.code) : undefined) ??
    asString(name);
  return {
    ...(typeof safeStatus === "number" && { status: safeStatus }),
    ...(safeCode && { code: safeCode }),
  };
}

const scrubText = (text: string) =>
  (text.includes("@") ? text.replace(EMAIL, REDACT_CENSOR) : text).replace(
    TOKEN,
    REDACT_CENSOR,
  );

function scrub(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (typeof value === "string") {
    return scrubText(value);
  }
  if (value instanceof Error) {
    return safeError(value);
  }
  if (
    typeof value !== "object" ||
    value === null ||
    value instanceof Date ||
    ArrayBuffer.isView(value)
  ) {
    return value;
  }
  // Only cycles and runaway depth are cut; an object met twice side by side is logged twice
  if (depth >= MAX_DEPTH || seen.has(value)) {
    return REDACT_CENSOR;
  }
  seen.add(value);
  const entries = Object.entries(value).map(([key, item]) => [
    key,
    // pino-http's req and res are reduced by their serializers
    (depth === 0 && (key === "req" || key === "res")) || item === undefined
      ? item
      : isSensitiveKey(key)
        ? REDACT_CENSOR
        : key === "err" || key === "error"
          ? safeError(item)
          : scrub(item, depth + 1, seen),
  ]);
  seen.delete(value);
  return Array.isArray(value)
    ? entries.map(([, item]) => item)
    : Object.fromEntries(entries);
}

/**
 * Removes secrets and personal data from a log object at any depth: sensitive keys are censored, e-mail addresses
 * inside strings replaced, and errors (an `Error`, or anything under `err`/`error`) reduced to status and code.
 * Class instances are walked like plain objects (own enumerable fields), except pino-http's top-level req and res.
 */
export const scrubLog = (object: Record<string, unknown>) =>
  scrub(object, 0, new WeakSet()) as Record<string, unknown>;

/**
 * pino `hooks.logMethod`: cleans the message text like any string value, and gives an error logged without a message
 * its name as the message (pino would copy the error's own text into `msg`).
 */
export function scrubLogMethod(
  this: unknown,
  args: unknown[],
  method: (...args: unknown[]) => void,
) {
  const [first, ...rest] = args;
  const error =
    first instanceof Error ? first : (first as { err?: unknown })?.err;
  const withMessage =
    error instanceof Error && rest[0] === undefined
      ? [first, error.name]
      : args;
  method.apply(
    this,
    withMessage.map((arg) => (typeof arg === "string" ? scrubText(arg) : arg)),
  );
}
