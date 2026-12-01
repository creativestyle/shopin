# @core/integration-kit

The typed contract between a shop's config, its integrations and the BFF: how an integration declares what it
serves, and how a shop chooses integrations in one config.

## Entry points

| Import                          | For                        | What it holds                                                                                                                                                                                                                                         |
| ------------------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@core/integration-kit`         | integration authors, shops | `defineIntegration`, `port`, `defineConfig`, `ConfigError` (a configuration problem: the BFF stops with its message, no stack), the port types, and the injectables a port receives: `PortOptions`, `RequestContext`, `TokenVault`, `CustomerContext` |
| `@core/integration-kit/testing` | integration authors        | `commerceContract` (the commerce contract suite), `buildPort` (builds a port as the BFF does; needs `@nestjs/testing`) and `recordedFetch` (replays recorded vendor responses)                                                                        |
| `@core/integration-kit/core`    | the framework              | `loadPorts`, `requiredEnv`, `validateConfig`, `storefrontData`. Its types are exported only under the `shopin-framework` export condition: not an API for integrations                                                                                |

## Extending

See [Extending SHOPin](../../docs/extending.md).

## Scripts

- `npm run build`: compiles to `dist/`.
- `npm run test`: builds, then runs `test/*.test.mjs` with `node --test` against `dist/`.
- `npm run check-types`: the sources and the type tests in `test/types.ts`.

## License

OSL-3.0 — see [root LICENSE](../../LICENSE).
