# @core/logger-config

Shared Pino logger configuration (log level, pretty print) for BFF and presentation.

## Usage

Import helpers (e.g. `getLogLevel`, `isPrettyPrintEnabled`, formatters) from `@core/logger-config`. Env: `LOG_LEVEL`, `LOG_PRETTY_PRINT` (see root `.env.example`).

## What a log line never carries

`createGcpFormatters` runs every log object through `scrubLog` (`src/scrub.ts`), at any depth, class instances included:

- keys of secrets and personal data (passwords, tokens, secrets, API and signing keys, cookies, authorization headers, e-mail, names, date of birth, phone numbers, address fields, IP, user agent) become `[REDACTED]`;
- e-mail addresses and tokens (`Bearer`/`Basic` values, JWTs, `token=`/`password=`/`secret=`/`api_key=` assignments) inside string values are replaced;
- errors (an `Error`, or an object under `err`/`error`) become `{ status, code }`; a string there keeps only a leading status and its `correlationId: <uuid>`, only in UUID shape (the BFF client's error text), anything else in it becomes `[REDACTED]`.

The message text goes through the same string rules (`scrubLogMethod`, set as `hooks.logMethod` in both loggers); an error logged without a message gets its name as the message. Phone numbers and street text inside free text are not detected, and child-logger bindings are not scrubbed: log variable data as fields, with a fixed message; bind only ids.
