// The built BFF's start as a process: with pretty printing off, every line it writes until it listens is a JSON log
// line, the start-up checks' warnings included (they run while the app is created, before its logger is set).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LISTENING, skip, startBff } from './support/start-bff.mjs'

test(
  'the start writes only JSON lines until the BFF listens',
  { skip },
  async () => {
    const { lines, stop } = await startBff()
    stop()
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
