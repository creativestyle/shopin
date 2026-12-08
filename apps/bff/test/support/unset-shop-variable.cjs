// Preloaded before the built BFF: every installed integration needs a variable nobody sets, so the shop check
// throws while app.module loads, before main.ts runs a line of its own
const wiring = require('@config/shop')

wiring.installed.forEach((entry, index) => {
  const { descriptor } = entry.integration
  wiring.installed[index] = {
    ...entry,
    integration: {
      ...entry.integration,
      descriptor: {
        ...descriptor,
        env: [...descriptor.env, 'BOOT_TEST_UNSET'],
      },
    },
  }
})
delete process.env.BOOT_TEST_UNSET
