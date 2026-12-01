import { chmodSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { RevocationList, revocationFile } from './revocations'
import { coreEnvProblems, loadEnvFile } from '../env/env-file'

const DAY = 24 * 60 * 60 * 1000

describe('session revocations survive a restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'revocations-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('a logout and a password change revoked before a restart stay revoked after it', () => {
    const file = join(dir, 'revocations.json')
    const before = new RevocationList(30 * DAY, () => file)
    before.revoke('sid-logged-out')
    before.revokeIdentity('idp:u-1', 1_000)
    // a new process reads the same file
    const after = new RevocationList(30 * DAY, () => file)
    expect(after.isRevoked({ sid: 'sid-logged-out' })).toBe(true)
    expect(
      after.isRevoked({ sid: 'other', iat: 999, identityKey: 'idp:u-1' })
    ).toBe(true)
    expect(
      after.isRevoked({ sid: 'other', iat: 1_001, identityKey: 'idp:u-1' })
    ).toBe(false)
    expect(after.isRevoked({ sid: 'still-valid' })).toBe(false)
  })

  it('production refuses to start without persistent storage for revocations', () => {
    expect(() => revocationFile({ NODE_ENV: 'production' })).toThrow(
      /BFF_SESSION_REVOCATIONS_FILE is not set/
    )
    expect(
      revocationFile({
        NODE_ENV: 'production',
        BFF_SESSION_REVOCATIONS_FILE: '/data/r.json',
      })
    ).toBe('/data/r.json')
    expect(revocationFile({ NODE_ENV: 'development' })).toBeUndefined()
  })

  it('a file that cannot be written: the revocation fails, and this instance still refuses the session', () => {
    const readOnly = join(dir, 'read-only-store')
    mkdirSync(readOnly)
    const file = join(readOnly, 'revocations.json')
    const list = new RevocationList(30 * DAY, () => file)
    list.load()
    chmodSync(readOnly, 0o500)
    try {
      expect(() => list.revoke('copied-sid')).toThrow(/EACCES/)
      expect(list.isRevoked({ sid: 'copied-sid' })).toBe(true)
      expect(() => list.revokeIdentity('idp:u-2', 1_000)).toThrow(/EACCES/)
      expect(
        list.isRevoked({ sid: 'other', iat: 999, identityKey: 'idp:u-2' })
      ).toBe(true)
    } finally {
      chmodSync(readOnly, 0o700)
    }
  })

  it("the boot stops when the revocation file's folder is not writable", () => {
    process.env.SHOPIN_IGNORE_ENV_FILE = '1'
    loadEnvFile()
    const readOnly = join(dir, 'read-only')
    mkdirSync(readOnly)
    chmodSync(readOnly, 0o500)
    try {
      for (const file of [
        join(readOnly, 'r.json'),
        join(dir, 'missing', 'r.json'),
      ]) {
        expect(
          coreEnvProblems({
            NODE_ENV: 'development',
            BFF_SESSION_REVOCATIONS_FILE: file,
          })
        ).toEqual(
          expect.arrayContaining([
            expect.stringMatching(
              /^BFF_SESSION_REVOCATIONS_FILE=.*is not writable/
            ),
          ])
        )
      }
      expect(
        coreEnvProblems({
          NODE_ENV: 'development',
          BFF_SESSION_REVOCATIONS_FILE: join(dir, 'ok.json'),
        }).filter((p) => p.includes('REVOCATIONS'))
      ).toEqual([])
    } finally {
      chmodSync(readOnly, 0o700)
    }
  })
})
