/**
 * Fails when a client chunk of the storefront's production build is over
 * `CHUNK_JS_KB` gzipped (budgets.ts). Run after the build:
 * `npm run budget:chunks -w @test/e2e`.
 */

import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { CHUNK_JS_KB, gzippedBytes, KB } from './budgets'

const chunksDir = path.resolve(
  __dirname,
  '../../../apps/presentation/.next/static/chunks'
)

const chunks = readdirSync(chunksDir, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.js'))
  .map((file) => ({
    file,
    bytes: gzippedBytes(readFileSync(path.join(chunksDir, file))),
  }))
  .sort((a, b) => b.bytes - a.bytes)

if (chunks.length === 0) {
  throw new Error(`No chunks in ${chunksDir}: build first (npm run build)`)
}

const kb = (bytes: number) => `${(bytes / KB).toFixed(1)} kB`
console.log(`Largest of ${chunks.length} client chunks (gzipped):`)
for (const { file, bytes } of chunks.slice(0, 5)) {
  console.log(`  ${kb(bytes)}  ${file}`)
}

const over = chunks.filter(({ bytes }) => bytes > CHUNK_JS_KB * KB)
if (over.length > 0) {
  console.error(`Over the ${CHUNK_JS_KB} kB chunk budget (budgets.ts):`)
  for (const { file, bytes } of over) {
    console.error(`  ${kb(bytes)}  ${file}`)
  }
  process.exit(1)
}
