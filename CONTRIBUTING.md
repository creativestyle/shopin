# Contributing

Thank you for your interest in contributing to the SHOPin storefront accelerator.

## Development setup

1. Clone the repository and run `npm run setup` in a terminal: it installs and creates `.env` (see [README](README.md)).
2. Run `npm run dev`.

## Code quality

- Run `npm run lint` and `npm run format` before committing.
- Run `npm run check-types` to verify TypeScript.
- Ensure tests pass: `npm run test`; when the change touches `integrations/` or `demo/`, also `npm run integrations:check`.

## Submitting changes

- Open an issue or pull request in the project repository.
- Keep commits focused and messages clear.
- Do not commit `.env` or any file containing secrets; use `.env.example` as a template only.

## License

By contributing, you agree that your contributions will be licensed under the [Open Software License 3.0 (OSL-3.0)](LICENSE).
