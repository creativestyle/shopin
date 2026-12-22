import type { ReadStream, WriteStream } from 'node:tty'

export const TOKEN_VARIABLE = 'CONTENTFUL_MANAGEMENT_ACCESS_TOKEN'

/** Asks for a secret without echoing it; `undefined` when nobody can type. */
export function askHidden(
  question: string,
  input: ReadStream = process.stdin,
  output: Pick<WriteStream, 'write'> = process.stdout
): Promise<string | undefined> {
  if (!input.isTTY) {
    return Promise.resolve(undefined)
  }
  const tty = input
  output.write(question)
  tty.setRawMode(true)
  tty.resume()
  return new Promise((resolve) => {
    let value = ''
    const done = (answer: string | undefined) => {
      tty.setRawMode(false)
      tty.pause()
      tty.off('data', onData)
      output.write('\n')
      resolve(answer)
    }
    const onData = (chunk: Buffer) => {
      for (const char of chunk.toString('utf8')) {
        if (char === '\r' || char === '\n') {
          return done(value.trim() || undefined)
        }
        if (char === '\u0003') {
          done(undefined)
          process.exit(130)
        }
        value =
          char === '\u007f' || char === '\b' ? value.slice(0, -1) : value + char
      }
    }
    tty.on('data', onData)
  })
}

/** The management token: from the environment, else asked for. It is kept in memory only. */
export async function managementToken(
  env: Record<string, string | undefined>,
  ask = askHidden
): Promise<string | undefined> {
  return (
    env[TOKEN_VARIABLE] ||
    (await ask(
      'Contentful management token (Settings → CMA tokens; not stored): '
    ))
  )
}
