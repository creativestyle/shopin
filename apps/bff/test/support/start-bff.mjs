// Starts the built BFF (dist/main.js) as a process and waits until it listens.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'

export const LISTENING = 'Nest application successfully started'

const wiring = createRequire(import.meta.url)('@config/shop')
/** node:test's skip for a start: a vendor would reach its platform. */
export const skip = wiring.installed.every(({ id }) => id === 'mock')
  ? false
  : 'needs the all-mock config: a vendor would reach its platform'

// The start log does not print the port, so PORT=0 won't do: take a free one
const freePort = () =>
  new Promise((resolve) => {
    const server = createServer().listen(0, () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })

/**
 * Resolves, once it listens, with its `url`, the lines it wrote, a `stop` and `exited`, its exit code and signal;
 * `env` adds to the start's env. Tracing and metrics are off unless `env` names an endpoint: a collector on the machine
 * would get the tests' data. `args` go to node.
 */
export async function startBff(env = {}, args = []) {
  const port = env.PORT ?? String(await freePort())
  const key = () => randomBytes(32).toString('base64')
  const bff = spawn(process.execPath, [...args, 'dist/main.js'], {
    cwd: new URL('../..', import.meta.url),
    env: {
      ...process.env,
      JWT_ENCRYPTION_KEY: key(),
      JWT_SIGNING_KEY: key(),
      CSRF_TOKEN_ENCRYPTION_KEY: key(),
      CSRF_TOKEN_SIGNING_KEY: key(),
      FRONTEND_URL: 'http://localhost:3000',
      PORT: port,
      OTEL_EXPORTER_OTLP_ENDPOINT: '',
      OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: '',
      OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: '',
      OTEL_METRICS_EXPORTER: '',
      LOG_LEVEL: 'info',
      LOG_PRETTY_PRINT: 'false',
      ...env,
    },
  })
  const exited = once(bff, 'exit')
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
  return {
    url: `http://127.0.0.1:${port}/bff`,
    lines,
    stop: () => bff.kill(),
    exited,
  }
}
