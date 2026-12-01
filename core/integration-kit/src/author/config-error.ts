/**
 * A problem with the shop's configuration (shopin.config.ts, .env), not a bug: the BFF stops its boot with the
 * message alone and no stack, because the person who reads it edits the configuration, not the code. Throw it, with
 * a message naming the fix, for what a configuration change repairs (a missing variable, a locale without a store
 * key); anything else stays a plain `Error`, so a bug keeps its stack.
 */
export class ConfigError extends Error {
  override name = 'ConfigError'
}
