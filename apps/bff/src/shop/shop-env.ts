import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { parseEnv } from 'util'

/** Sets what a `.env` file names and the environment leaves unset: the real environment wins. */
export function loadEnvFile(file: string): void {
  if (!existsSync(file)) {
    return
  }
  for (const [name, value] of Object.entries(
    parseEnv(readFileSync(file, 'utf8'))
  )) {
    process.env[name] ??= value
  }
}

// The root .env, loaded before the shop is resolved, so its check sees it (here as in dist/shop)
loadEnvFile(join(__dirname, '../../../../.env'))
