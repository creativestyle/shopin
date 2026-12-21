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
// Credentials inside free text: Bearer and Basic values, JWTs, assignments to a key ending in a token, password,
// secret or api key name (URLs, form bodies); the key prefix is bounded, so the scan stays linear
const TOKEN =
  /\b(?:bearer|basic)\s+[A-Za-z0-9+/._~-]+=*|\beyJ[\w-]+\.[\w-]+\.[\w-]*|[\w-]{0,40}(?:tokens?|passw(?:or)?ds?|pwd|secrets?|api[_-]?keys?)=[^\s&"']+/gi;
const MAX_DEPTH = 10;

const isSensitiveKey = (key: string) => {
  const normalized = key.toLowerCase().replace(/[-_]/g, "");
  return SENSITIVE_KEYS.has(normalized) || SENSITIVE_ENDINGS.test(normalized);
};

const asString = (value: unknown) =>
  typeof value === "string" ? value : undefined;

// A BFF client's error text, `409 Conflict (BFF POST /cart, correlationId: <uuid>)`: only the status and correlation
// id, kept only in its UUID shape
const ERROR_TEXT =
  /^(\d{3})\b(?:.*?correlationId: ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b)?/i;

const safeErrorText = (text: string) => {
  const match = ERROR_TEXT.exec(text);
  return match
    ? match[1] + (match[2] ? ` correlationId: ${match[2]}` : "")
    : REDACT_CENSOR;
};

/**
 * An error as its safe fields only: the upstream status (also from a client's `response.status`) and a code. A
 * client's plain `{ error }` wrapper (thrown when no answer came back) is read through its `error`. The code is a
 * fetch system code such as ECONNREFUSED (from `cause.code`, or `error.cause.code` where a client keeps the fetch
 * failure on `error`), else the error's own string code, else the first string code in a platform answer's
 * `body.errors`, else the error's name. A string keeps only a leading status and its correlation id; any other
 * non-object is censored. An `Error` with no status of its own keeps the status and correlation id that start its
 * text, as a BFF client's error carries them.
 */
function safeError(error: unknown) {
  if (typeof error === "string") {
    return safeErrorText(error);
  }
  if (!(error instanceof Object)) {
    return REDACT_CENSOR;
  }
  const wrapped = (error as { error?: unknown }).error;
  const source =
    !(error instanceof Error) && wrapped instanceof Object ? wrapped : error;
  type Fetched = { cause?: { code?: unknown } };
  const { statusCode, status, code, name, body, cause, response } =
    source as Record<string, unknown>;
  const ownStatus =
    typeof statusCode === "number"
      ? statusCode
      : (status ?? (response as { status?: unknown } | undefined)?.status);
  const fromText =
    typeof ownStatus !== "number" && error instanceof Error
      ? ERROR_TEXT.exec(error.message)
      : null;
  const safeStatus = fromText ? Number(fromText[1]) : ownStatus;
  const errors = (body as { errors?: { code?: unknown }[] } | undefined)
    ?.errors;
  const safeCode =
    asString((cause as Fetched["cause"])?.code) ??
    asString((source as { error?: Fetched }).error?.cause?.code) ??
    asString(code) ??
    (Array.isArray(errors) ? asString(errors[0]?.code) : undefined) ??
    asString(name);
  return {
    ...(typeof safeStatus === "number" && { status: safeStatus }),
    ...(safeCode && { code: safeCode }),
    ...(fromText?.[2] && { correlationId: fromText[2] }),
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
    // pino-http's raw req and res (class instances) are reduced by their serializers; plain ones are scrubbed
    (depth === 0 &&
      (key === "req" || key === "res") &&
      item instanceof Object &&
      Object.getPrototypeOf(item) !== Object.prototype) ||
    item === undefined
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
 * inside strings replaced, and errors (an `Error`, or an object under `err`/`error`) reduced to status and code; a
 * string there keeps only its status and correlation id.
 * Class instances are walked like plain objects (own enumerable fields), except pino-http's top-level req and res.
 */
export const scrubLog = (object: Record<string, unknown>) =>
  scrub(object, 0, new WeakSet()) as Record<string, unknown>;

/**
 * pino `hooks.logMethod`: cleans the message text like any string value, and gives an error (any object under `err`) logged
 * without a message its string name, else `Error`, as the message (pino would copy the error's own text into `msg`).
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
    error instanceof Object && rest[0] === undefined
      ? [first, asString((error as { name?: unknown }).name) ?? "Error"]
      : args;
  method.apply(
    this,
    withMessage.map((arg) => (typeof arg === "string" ? scrubText(arg) : arg)),
  );
}
