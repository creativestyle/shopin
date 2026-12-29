// Preloaded before the built BFF: every category's platform rejects its credentials at start, so any call to one of
// them answers 503
const { Module } = require('@nestjs/common')
const wiring = require('@config/shop')

wiring.installed.forEach(({ id, integration }, index) => {
  class Check {}
  class Rejected {}
  Module({
    imports: [integration.module],
    providers: [{ provide: Check, useValue: { check: async () => false } }],
    exports: [integration.module, Check],
  })(Rejected)
  wiring.installed[index] = {
    id,
    integration: { ...integration, module: Rejected, credentialsCheck: Check },
  }
})
