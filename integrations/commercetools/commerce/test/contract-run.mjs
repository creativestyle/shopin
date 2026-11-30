/**
 * The commerce contract suite (`@core/integration-kit/testing`) run against a commercetools project, the same way when
 * recording (record-contract.mjs, against the real project) and when replaying (commerce-contract-recorded.test.mjs,
 * against the recording). Each case gets its own made-up names (`unique`), so a case's requests do not depend on
 * which cases ran before it.
 */
import testing from '@core/integration-kit/testing'
import descriptor from '../dist/shopin.js'
import { TokenVault } from '@core/integration-kit'
import storeChannels from '../dist/services/store-channels.service.js'
import core from '@integrations/commercetools-core'

const { buildPort, commerceContract } = testing
const { commercetools } = descriptor
const { STORE_CHANNELS, StoreChannels } = storeChannels
const { ServerClientService } = core

/** Where the recording lives. */
export const RECORDING = new URL(
  './recorded/commerce-contract.json',
  import.meta.url
)

/** The stores of the demo project, per locale of config/locales.json: used when no other keys are given. */
export const STORE_KEYS = { 'en-US': 'us-store', 'de-DE': 'eu-store' }

/**
 * The store keys to record against: `COMMERCETOOLS_STORE_KEYS` (`en-US:key,de-DE:key`, as setup writes it) when set,
 * else the demo project's. The recording keeps them, so the replay builds the port with the same stores.
 */
export function storeKeysFrom(value) {
  const pairs = (value ?? '')
    .split(',')
    .map((pair) => pair.split(':').map((part) => part.trim()))
    .filter(([locale, key]) => locale && key)
  return pairs.length ? Object.fromEntries(pairs) : STORE_KEYS
}

/** What the recording shows instead of the project's own hosts and key (it is committed). */
export const RECORDED = {
  apiUrl: 'https://api.recorded.invalid',
  authUrl: 'https://auth.recorded.invalid',
  projectKey: 'recorded-project',
}

/**
 * One shopper's session for one case, as the BFF holds it in its encrypted cookie: a single token vault every port of
 * the case reads (a guest who signs in keeps the anonymous token the guest cart was made with, which `attachGuestCart`
 * needs), empty until the first cart or wishlist is created.
 */
class SessionVault {
  #entry
  async get() {
    return this.#entry
  }
  async set(tokens, customer) {
    this.#entry = { ...tokens, customer }
  }
  clear() {
    this.#entry = undefined
  }
}

/**
 * What the BFF does around the port's own calls (apps/bff: BaseAuthenticatedService.ensureSession): before a cart or
 * a wishlist is created, a guest session (the port's `guestSession`, a commercetools anonymous token) is put in the
 * vault when it holds no token. Without it the shopper's `me()` calls carry no token and commercetools answers 401
 * `invalid_token`.
 */
function withGuestSession(port, vault) {
  const ensure = async () => {
    if (port.guestSession && !(await vault.get())?.accessToken) {
      await vault.set(await port.guestSession.createGuestSession(), false)
    }
  }
  const before = (service, method) => {
    const target = port[service]
    const call = target?.[method]
    if (typeof call === 'function') {
      target[method] = async (...args) => {
        await ensure()
        return call.apply(target, args)
      }
    }
  }
  before('cartService', 'createCart')
  before('wishlistService', 'getOrCreateWishlist')
  return port
}

/**
 * The port's server client, built once per case as the BFF builds it once at boot. The SDK keeps the global `fetch`
 * its API calls go through when the client is built (@commercetools/ts-client `withHttpMiddleware`; the token request
 * reads it per call), so it is built with a `fetch` that forwards to the global one at call time: a case that replaces
 * `fetch` (the 5xx case, the replay) reaches the client's API calls as an outage reaches the BFF's.
 */
function serverClient(options) {
  const real = globalThis.fetch
  globalThis.fetch = (...args) => globalThis.fetch(...args)
  try {
    return new ServerClientService(options)
  } finally {
    globalThis.fetch = real
  }
}

/**
 * The contract cases over a port built with `options` (the project's, or the recorded ones), with `data` (the
 * project's product, category and what the API client may do), on the stores `storeKeys`.
 *
 * Before each case, with the network as the case finds it, the start-up check's store read runs once (as the BFF does
 * at boot), and every port of the case shares those stores' channels, one server client (the BFF's port is built once,
 * so its server token is fetched at boot and kept) and one shopper session. So a case that breaks `fetch` (the 5xx
 * case) breaks only the calls it makes, not the start-up read or the server token request.
 */
export function contractCases(options, data, storeKeys = STORE_KEYS) {
  let caseNo = 0
  let n = 0
  let session
  const build = (as, providers = []) =>
    buildPort(commercetools({ storeKeys }).ports.commerce(), {
      ...as,
      storefrontUrl: 'https://shop.test',
      options,
      locales: Object.keys(storeKeys),
      providers,
    })
  const cases = commerceContract(
    async (as) =>
      withGuestSession(
        await build(as, [
          { provide: TokenVault, useValue: session.vault },
          { provide: StoreChannels, useValue: session.channels },
          { provide: ServerClientService, useValue: session.server },
        ]),
        session.vault
      ),
    { ...data, unique: () => `rec${caseNo}x${++n}` }
  )
  return cases.map((c, i) => ({
    name: c.name,
    run: async (...context) => {
      caseNo = i
      n = 0
      // the BFF's start-up check: the stores' distribution channels, read once with the port's server client (its
      // token fetched then), both kept for every request
      const server = serverClient(options)
      const channels = (
        await build({}, [{ provide: ServerClientService, useValue: server }])
      )[STORE_CHANNELS]
      await channels.load()
      session = { vault: new SessionVault(), channels, server }
      return c.run(...context)
    },
  }))
}
