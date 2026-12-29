import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import type { ReadStream } from 'node:tty'
import { askHidden, managementToken, TOKEN_VARIABLE } from '../lib/token'

describe('the management token', () => {
  it('comes from the environment without asking', async () => {
    let asked = false
    const token = await managementToken(
      { [TOKEN_VARIABLE]: 'from-env' },
      async () => {
        asked = true
        return 'typed'
      }
    )
    assert.equal(token, 'from-env')
    assert.equal(asked, false)
  })

  it('is asked for when the environment has none', async () => {
    assert.equal(await managementToken({}, async () => 'typed'), 'typed')
  })

  it('is not asked for when nobody can type', async () => {
    const input = Object.assign(new PassThrough(), { isTTY: false })
    const output = new PassThrough()
    assert.equal(
      await askHidden('token: ', input as unknown as ReadStream, output),
      undefined
    )
    assert.equal(output.read(), null)
  })

  it('is typed without echo, takes backspace, and gives the terminal back', async () => {
    const rawMode: boolean[] = []
    const input = Object.assign(new PassThrough(), {
      isTTY: true,
      setRawMode: (mode: boolean) => rawMode.push(mode),
    })
    let written = ''
    const output = {
      write: (text: string) => {
        written += text
        return true
      },
    }
    const answer = askHidden('token: ', input as unknown as ReadStream, output)
    input.write('ab\u007fc\r')
    assert.equal(await answer, 'ac')
    assert.deepEqual(rawMode, [true, false])
    assert.equal(input.listenerCount('data'), 0)
    assert.equal(input.isPaused(), true)
    assert.equal(written, 'token: \n')
  })
})
