import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { pathToFileURL } from 'node:url'
import { bootstrap, type Ask } from './bootstrap'

const root = resolve(__dirname, '..', '..', '..', '..')
const envFile = join(root, '.env')

/** The terminal prompt; while a secret is typed, nothing is echoed. */
function terminalAsk(): Ask {
  let muted = false
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!muted) {
        process.stdout.write(chunk as Buffer)
      }
      done()
    },
  })
  return async (question, secret) => {
    const prompt = createInterface({
      input: process.stdin,
      output,
      // raw mode: the terminal itself echoes nothing, readline echoes through the muted output
      terminal: true,
    })
    process.stdout.write(question)
    muted = secret
    try {
      return (await prompt.question('')).trim()
    } finally {
      muted = false
      prompt.close()
      if (secret) {
        process.stdout.write('\n')
      }
    }
  }
}

async function main() {
  if (existsSync(envFile)) {
    process.loadEnvFile(envFile)
  }
  const shop = (
    await import(pathToFileURL(join(root, 'config/shop/shopin.config.ts')).href)
  ).default
  const canType =
    process.stdin.isTTY && !process.env.CI && !process.argv.includes('--yes')
  process.exitCode = await bootstrap({
    shop,
    env: process.env,
    envFile,
    fetch,
    ask: canType ? terminalAsk() : undefined,
    log: (line) => console.log(line),
  })
}

void main()
