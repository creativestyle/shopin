// The built BFF's start as a process: with pretty printing off, every line it writes until it listens is a JSON log
// line, the start-up checks' warnings included (they run while the app is created, before its logger is set).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'

const LISTENING = 'Nest application successfully started'
const wiring = createRequire(import.meta.url)('@config/shop')
const skip = wiring.installed.every(({ id }) => id === 'mock')
  ? false
  : 'needs the all-mock config: a vendor would reach its platform'

test(
  'the start writes only JSON lines until the BFF listens',
  { skip },
  async () => {
    const key = () => randomBytes(32).toString('base64')
    const bff = spawn(process.execPath, ['dist/main.js'], {
      cwd: new URL('..', import.meta.url),
      env: {
        ...process.env,
        JWT_ENCRYPTION_KEY: key(),
        JWT_SIGNING_KEY: key(),
        CSRF_TOKEN_ENCRYPTION_KEY: key(),
        CSRF_TOKEN_SIGNING_KEY: key(),
        FRONTEND_URL: 'http://localhost:3000',
        PORT: '0',
        LOG_LEVEL: 'info',
        LOG_PRETTY_PRINT: 'false',
      },
    })
    const lines = []
    try {
      await new Promise((resolve, reject) => {
        let rest = ''
        const read = (chunk) => {
          const text = rest + chunk
          const complete = text.split('\n')
          rest = complete.pop()
          lines.push(...complete.filter(Boolean))
          if (lines.some((line) => line.includes(LISTENING))) {
            resolve()
          }
        }
        bff.stdout.setEncoding('utf8').on('data', read)
        bff.stderr.setEncoding('utf8').on('data', read)
        bff.on('exit', (code) =>
          reject(new Error(`the BFF exited (${code}):\n${lines.join('\n')}`))
        )
      })
    } finally {
      bff.kill()
    }
    const before = lines.slice(
      0,
      lines.findIndex((line) => line.includes(LISTENING))
    )
    assert.ok(before.length > 0)
    for (const line of before) {
      assert.doesNotThrow(() => JSON.parse(line), line)
    }
  }
)
