// Preloaded before the built BFF: a provider logs a warning with an error that holds personal data, then throws, so
// the start fails after that line was logged
const { Logger, Module } = require('@nestjs/common')
const wiring = require('@config/shop')

const [first] = wiring.installed
class WarnThenFail {}
Module({
  imports: [first.integration.module],
  providers: [
    {
      provide: 'WARN_THEN_FAIL',
      useFactory: () => {
        new Logger('StartCheck').warn(
          { err: new Error('Jane Doe, +49 170 1234567: request failed') },
          'Could not check at start'
        )
        throw new Error('the provider failed')
      },
    },
  ],
  exports: [first.integration.module],
})(WarnThenFail)
wiring.installed[0] = {
  ...first,
  integration: { ...first.integration, module: WarnThenFail },
}
