// Starts the built BFF (dist/main.js) as a process and waits until it listens.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'

export const LISTENING = 'Nest application successfully started'

const wiring = createRequire(import.meta.url)('@config/shop')
/** node:test's skip for a start: a vendor would reach its platform. */
export const skip = wiring.installed.every(({ id }) => id === 'mock')
  ? false
  : 'needs the all-mock config: a vendor would reach its platform'

/** Resolves, once it listens, with the lines it wrote and a `stop`; `env` adds to the start's env. */
export async function startBff(env) {
  const key = () => randomBytes(32).toString('base64')
  const bff = spawn(process.execPath, ['dist/main.js'], {
    cwd: new URL('../..', import.meta.url),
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
      ...env,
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
  } catch (error) {
    bff.kill()
    throw error
  }
  return { lines, stop: () => bff.kill() }
}
