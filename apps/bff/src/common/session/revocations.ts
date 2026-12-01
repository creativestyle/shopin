import { randomUUID } from 'node:crypto'
import {
  closeSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname } from 'node:path'

const codeOf = (error: unknown) => (error as { code?: string }).code

/**
 * Why the revocation file cannot be used, or undefined: its folder must take a new file (every write creates one).
 * Checked at boot, so a read-only or missing mount stops the start instead of the first logout.
 */
export function revocationFileProblem(file: string): string | undefined {
  const probe = `${file}.${randomUUID()}.probe`
  try {
    closeSync(openSync(probe, 'wx'))
    rmSync(probe, { force: true })
    return undefined
  } catch (error) {
    return `BFF_SESSION_REVOCATIONS_FILE=${file}: its folder ${dirname(file)} is not writable (${codeOf(error) ?? String(error)}); the BFF needs to write there (persistent storage)`
  }
}

interface Saved {
  sessions: [string, number][]
  identities: [string, { before: number; until: number }][]
}

/**
 * Server-side session revocation. A session cookie is self-contained, so signing out, changing or resetting the
 * password must also make copies of it useless:
 * - `revoke(sid)`: one session (logout);
 * - `revokeIdentity(key, before)`: every session of an identity issued up to `before` (password change, reset).
 * Entries expire after the session's idle lifetime, when the cookie is dead anyway.
 *
 * With `file` (resolved on first use, after the BFF has read its environment), every change is written to that
 * file (atomically) and read back at start-up, so a revocation survives a restart or a deploy. One BFF instance
 * owns the file; a shared store for several instances is a follow-up.
 */
export class RevocationList {
  private readonly sessions = new Map<string, number>()
  private readonly identities = new Map<
    string,
    { before: number; until: number }
  >()

  private file: string | undefined
  private loaded = false

  constructor(
    private readonly ttlMs: number,
    private readonly fileOf: () => string | undefined
  ) {}

  /** Reads the file once (and fails loudly when production has none). The BFF calls it at boot. */
  load(): void {
    if (this.loaded) {
      return
    }
    this.loaded = true
    this.file = this.fileOf()
    if (!this.file) {
      return
    }
    let saved: Saved
    try {
      saved = JSON.parse(readFileSync(this.file, 'utf8')) as Saved
    } catch (error) {
      if (codeOf(error) === 'ENOENT') {
        return
      }
      throw error
    }
    for (const [k, v] of saved.sessions ?? []) {
      this.sessions.set(k, v)
    }
    for (const [k, v] of saved.identities ?? []) {
      this.identities.set(k, v)
    }
  }

  revoke(sid: string, now = Date.now()): void {
    this.load()
    this.sessions.set(sid, now + this.ttlMs)
    this.save(now)
  }

  revokeIdentity(key: string, before: number, now = Date.now()): void {
    this.load()
    this.identities.set(key, { before, until: now + this.ttlMs })
    this.save(now)
  }

  isRevoked(
    session: { sid?: string; iat?: number; identityKey?: string },
    now = Date.now()
  ): boolean {
    this.load()
    if (session.sid && (this.sessions.get(session.sid) ?? 0) > now) {
      return true
    }
    const identity = session.identityKey
      ? this.identities.get(session.identityKey)
      : undefined
    return Boolean(
      identity && identity.until > now && (session.iat ?? 0) <= identity.before
    )
  }

  private prune(now: number): void {
    for (const [k, until] of this.sessions) {
      if (until <= now) {
        this.sessions.delete(k)
      }
    }
    for (const [k, v] of this.identities) {
      if (v.until <= now) {
        this.identities.delete(k)
      }
    }
  }

  /**
   * Writes the list atomically: a temp file, then a rename over the file. The change is already in memory, so this
   * instance refuses the session even when the write fails (it fails loudly).
   */
  private save(now: number): void {
    this.prune(now)
    if (!this.file) {
      return
    }
    const saved: Saved = {
      sessions: [...this.sessions],
      identities: [...this.identities],
    }
    const tmp = `${this.file}.${randomUUID()}.tmp`
    writeFileSync(tmp, JSON.stringify(saved))
    renameSync(tmp, this.file)
  }
}

/**
 * Where revocations are kept: `BFF_SESSION_REVOCATIONS_FILE` (a path on persistent storage). Production refuses
 * to start without it, because an in-memory list forgets every logout on the next deploy.
 */
export function revocationFile(
  env: Record<string, string | undefined> = process.env
): string | undefined {
  const file = env.BFF_SESSION_REVOCATIONS_FILE?.trim() || undefined
  if (!file && env.NODE_ENV === 'production') {
    throw new Error(
      'BFF_SESSION_REVOCATIONS_FILE is not set: in production, logout and password changes must be remembered across restarts (a path on persistent storage)'
    )
  }
  return file
}
