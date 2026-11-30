/** Anything with `parse`: a Zod schema fits. */
export interface Parser<T> {
  parse(data: unknown): T
}

/**
 * A contract with the shop's extension (docs/extending.md): the extension's own fields, plus the base contract
 * validated as always. The base wins for its own fields, so an extension adds fields and cannot loosen or drop
 * what the framework relies on.
 */
export function extended<T>(base: Parser<T>, extension?: Parser<T>): Parser<T> {
  if (!extension) {
    return base
  }
  return {
    parse: (data) =>
      ({
        ...(extension.parse(data) as object),
        ...(base.parse(data) as object),
      }) as T,
  }
}
