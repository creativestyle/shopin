/**
 * BFF_INTERNAL_SECRET, or undefined when it is unset or blank. Server only. A value that no header can carry is refused
 * here, because the error `fetch` throws for it quotes the value, and that error is logged.
 */
export function readInternalSecret(): string | undefined {
  const secret = process.env.BFF_INTERNAL_SECRET?.trim()
  if (secret && /[^\x20-\x7e]/.test(secret)) {
    throw new Error(
      'BFF_INTERNAL_SECRET may hold only printable ASCII characters, no line break'
    )
  }
  return secret || undefined
}
