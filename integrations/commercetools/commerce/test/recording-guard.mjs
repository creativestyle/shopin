/**
 * What a recording may contain. The recording stays local (git-ignored, never committed), yet it is written to disk
 * from a real project, so this is an allow-list, not a scrubber: anything it does not expect is a problem. Used by
 * the recorder before it writes (with the project's own values from .env, which must not appear at all).
 */

/** Hosts a recording may name: the recorded stand-ins and commercetools' product image CDN. */
const ALLOWED_HOSTS = [
  /^api\.recorded\.invalid$/,
  /^auth\.recorded\.invalid$/,
  /^images\.[a-z0-9-]+\.aws\.commercetools\.com$/,
]

/** Fields that hold credentials: their value must be the recorder's placeholder. */
const TOKEN_FIELDS = ['access_token', 'refresh_token', 'id_token']

/** Fields that must never be in a recording, whatever their value. */
const FORBIDDEN_FIELDS = [
  'password',
  'clientSecret',
  'client_secret',
  'clientId',
  'client_id',
  'authorization',
  'Authorization',
]

/**
 * The problems in a recording's text: credentials, foreign hosts, real e-mail addresses, and any of `secrets`
 * (the project's own values, e.g. the client id, secret, project key and hosts). Empty when it may be written.
 */
export function recordingProblems(text, secrets = []) {
  const problems = []
  for (const secret of secrets.filter((s) => s && s.length >= 4)) {
    if (text.includes(secret)) {
      problems.push(
        'contains a value from .env (a credential, the project key or a host)'
      )
      break
    }
  }
  for (const [, host] of text.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) {
    if (!ALLOWED_HOSTS.some((allowed) => allowed.test(host))) {
      problems.push(`names the host ${host}`)
    }
  }
  if (/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/.test(text)) {
    problems.push('contains a JSON web token')
  }
  if (/Bearer\s+(?!recorded-)[A-Za-z0-9._~+/=-]{8,}/.test(text)) {
    problems.push('contains a bearer token')
  }
  for (const [, email] of text.matchAll(
    /([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g
  )) {
    if (!/@example\.(com|org|net)$/i.test(email)) {
      problems.push(`contains the e-mail address ${email}`)
    }
  }
  const walk = (value) => {
    if (Array.isArray(value)) return value.forEach(walk)
    if (!value || typeof value !== 'object') return
    for (const [key, inner] of Object.entries(value)) {
      if (
        FORBIDDEN_FIELDS.includes(key) &&
        inner !== undefined &&
        inner !== null
      ) {
        problems.push(`has a "${key}" field`)
      }
      if (
        TOKEN_FIELDS.includes(key) &&
        typeof inner === 'string' &&
        !inner.startsWith('recorded-')
      ) {
        problems.push(`has a real "${key}"`)
      }
      walk(inner)
    }
  }
  try {
    walk(JSON.parse(text))
  } catch {
    problems.push('is not JSON')
  }
  return [...new Set(problems)]
}
