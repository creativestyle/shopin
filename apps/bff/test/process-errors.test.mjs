// The built BFF's failed starts as a process: each path ends with exit code 1 and one fatal JSON line naming the
// BFF's layer. Lines are searched: a start writes other lines before it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:net'
import { createRequire } from 'node:module'

const wiring = createRequire(import.meta.url)('@config/shop')
const onlyMock = wiring.installed.every(({ id }) => id === 'mock')
  ? {}
  : { skip: 'needs the all-mock config: a vendor would reach its platform' }

const key = () => randomBytes(32).toString('base64')

function start({ env = {}, preload } = {}) {
  const args = preload
    ? ['--require', new URL(preload, import.meta.url).pathname, 'dist/main.js']
    : ['dist/main.js']
  const bff = spawn(process.execPath, args, {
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
      ...env,
    },
  })
  let output = ''
  bff.stdout.setEncoding('utf8').on('data', (chunk) => (output += chunk))
  bff.stderr.setEncoding('utf8').on('data', (chunk) => (output += chunk))
  return new Promise((resolve) =>
    bff.on('exit', (code) => resolve({ code, lines: output.split('\n') }))
  )
}

function fatalLine(lines) {
  return lines
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line))
    .find((entry) => entry.severity === 'CRITICAL')
}

function assertFatal({ code, lines }, msg, errorMessage) {
  const output = lines.join('\n')
  assert.equal(code, 1, output)
  const fatal = fatalLine(lines)
  assert.ok(fatal, `no fatal JSON line:\n${output}`)
  assert.equal(fatal.layer, 'bff')
  assert.equal(fatal.msg, msg)
  assert.match(fatal.error.message, errorMessage)
}

test('a shop check that throws while app.module loads', async () => {
  const result = await start({ preload: './support/unset-shop-variable.cjs' })

  assertFatal(result, 'Uncaught exception', /BOOT_TEST_UNSET/)
})

test('NODE_ENV=production on the mock', onlyMock, async () => {
  const result = await start({ env: { NODE_ENV: 'production' } })

  assertFatal(result, 'Uncaught exception', /allowDemoInProduction: true/)
})

test('a secret in the shop config: the log names it, without its value', async () => {
  const code = `import { createRequire } from 'node:module'
    const { config, installed } = createRequire(process.cwd() + '/')('@config/shop')
    const descriptor = { category: 'search', env: [], options: {}, secrets: ['ACME_TOKEN'] }
    installed.push({ id: 'acme', integration: { descriptor } })
    config.returns = { acmeToken: 's3cret-value' }`
  const result = await start({
    env: {
      NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(code)}`,
    },
  })

  assertFatal(result, 'Uncaught exception', /"acmeToken" is a secret/)
  assert.doesNotMatch(result.lines.join('\n'), /s3cret-value/)
})

test('a provider that fails while Nest creates the app', onlyMock, async () => {
  const result = await start({ env: { JWT_SIGNING_KEY: 'too-short' } })

  assertFatal(result, 'BFF failed to start', /JWT_SIGNING_KEY/)
})

test(
  'a failed start logs what came before it scrubbed, as JSON',
  onlyMock,
  async () => {
    const result = await start({ preload: './support/warn-then-fail.cjs' })
    const output = result.lines.join('\n')

    assertFatal(result, 'BFF failed to start', /the provider failed/)
    assert.doesNotMatch(output, /Jane Doe|170 1234567/)
    const warned = result.lines
      .filter((line) => line.startsWith('{'))
      .map((line) => JSON.parse(line))
      .find(({ msg }) => msg === 'Could not check at start')
    assert.ok(warned, output)
    assert.equal(warned.context, 'StartCheck')
  }
)

test('a port already in use', onlyMock, async () => {
  const held = createServer()
  await new Promise((resolve) => held.listen(0, resolve))
  try {
    const result = await start({
      env: { PORT: String(held.address().port) },
    })

    assertFatal(result, 'BFF failed to start', /EADDRINUSE/)
  } finally {
    held.close()
  }
})
