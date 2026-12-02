/**
 * Shopper isolation by construction: every port is built per request, so even a port service that keeps the
 * shopper's token in a field (the careless fixture below) cannot hand one shopper's data to another, whatever the
 * order the requests interleave in. Only what a port lists in `shared` lives per process (its guard at start:
 * shared-providers.spec.ts).
 */
import {
  CORE_ENV,
  exactEnv,
  boot,
  request,
  useConfig,
  bff,
  type Jar,
} from "./harness";
import { Inject, Injectable } from "@nestjs/common";
import {
  defineConfig,
  defineIntegration,
  port,
  TokenVault,
} from "@core/integration-kit";
import { inMemoryCommerce } from "./fixtures";

const SHARED = Symbol("shared by every request");

/** Holds a request inside the port until the test lets it go. */
let release!: () => void;
const gate = new Promise<void>((r) => (release = r));
let built = 0;

/** A port service that caches the shopper's token in a field: a leak if it were one per process. */
@Injectable()
class CarelessPages {
  private token?: string;
  readonly instance = ++built;

  constructor(
    @Inject(TokenVault) private readonly vault: TokenVault,
    @Inject(SHARED) private readonly shared: { id: number },
  ) {}

  async whoAmI(wait: boolean) {
    this.token ??= (await this.vault.get())?.accessToken;
    if (wait) await gate;
    return {
      token: this.token,
      instance: this.instance,
      shared: this.shared.id,
    };
  }
}

const careless = defineIntegration({
  id: "careless",
  label: "careless",
  description:
    "test fixture: a port service that keeps the shopper's token in a field",
  ports: {
    cms: () =>
      port("cms", {
        shared: [
          { provide: SHARED, useFactory: () => ({ id: Math.random() }) },
        ],
        providers: [CarelessPages],
        inject: [CarelessPages],
        useFactory: (pageService: CarelessPages) =>
          ({ pageService, layoutService: {} }) as never,
      }),
    // a port built by its factory alone (no providers), caching the token in the factory's closure
    psp: () =>
      port("psp", {
        inject: [TokenVault],
        useFactory: (vault: TokenVault) => {
          let token: string | undefined;
          return {
            paymentService: {
              whoAmI: async () => (token ??= (await vault.get())?.accessToken),
            },
          } as never;
        },
      }),
  },
});

const commerce = inMemoryCommerce({ id: "local" });
let app: Awaited<ReturnType<typeof boot>>;

beforeAll(async () => {
  useConfig(() => defineConfig({ commerce, cms: careless, psp: careless }));
  exactEnv({ ...CORE_ENV });
  app = await boot();
});
afterAll(() => app?.close());

/** A browser whose vault holds `accessToken` for the careless port. */
async function shopper(accessToken: string): Promise<Jar> {
  const { VaultService } = bff("common/vault/vault.service");
  const { TokenEncryptionService } = bff(
    "common/token-management/token-encryption.service",
  );
  const jar: Jar = {};
  const res = {
    cookie: (n: string, v: string) => (jar[n] = v),
    clearCookie: (n: string) => delete jar[n],
  };
  const vault = VaultService.forRequest(
    { cookies: {}, res },
    app.get(TokenEncryptionService, { strict: false }),
  );
  for (const part of ["cms", "psp"]) {
    await vault.set(
      part,
      "careless",
      { accessToken, refreshToken: `${accessToken}-r`, expiresIn: 60 },
      false,
    );
  }
  return jar;
}

type WhoAmI = { token: string; instance: number; shared: number };

describe("shopper isolation", () => {
  it("two shoppers interleaved: each request acts with its own token, even through a port that caches it", async () => {
    const { Services } = bff("data-source/ports.module");
    // each request resolves its own graph, as the BFF does for every HTTP request
    const a = await request(app, await shopper("token-A"));
    const b = await request(app, await shopper("token-B"));
    const servicesA = await a.get(Services);
    const servicesB = await b.get(Services);

    // A reads its token, then waits inside the port; B runs to the end meanwhile
    const pendingA = a.serve(
      (): Promise<WhoAmI> => servicesA.pageService.whoAmI(true),
    );
    const doneB: WhoAmI = await b.serve(() =>
      servicesB.pageService.whoAmI(false),
    );
    release();
    const doneA = await pendingA;

    expect(doneA.token).toBe("token-A");
    expect(doneB.token).toBe("token-B");
    expect(doneA.instance).not.toBe(doneB.instance);
    // one port per request: A's second call meets A's own port again
    expect(
      (await a.serve(() => servicesA.pageService.whoAmI(false))).instance,
    ).toBe(doneA.instance);
    // what a port lists in `shared` is one per process
    expect(doneA.shared).toBe(doneB.shared);
  });

  it("a port built by its factory alone keeps nothing from one request in the next", async () => {
    const { Services } = bff("data-source/ports.module");
    for (const token of ["token-A", "token-B"]) {
      const r = await request(app, await shopper(token));
      const services = await r.get(Services);
      expect(await r.serve(() => services.paymentService.whoAmI())).toBe(token);
    }
  });

  it("a port cannot read the shopper's credentials from the request headers", async () => {
    const { RequestContext } = require("@core/integration-kit");
    const r = await request(app, await shopper("token-A"));
    const context = app.get(RequestContext, { strict: false });
    for (const name of ["cookie", "Authorization"]) {
      expect(() => r.serve(() => context.header(name))).toThrow(
        "never reads the shopper's credentials",
      );
    }
    expect(r.serve(() => context.header("accept-language"))).toBe("en-US");
  });

  it("outside a request, this request's providers is an error, not the configured defaults", () => {
    expect(() => bff("data-source/providers").currentProviders()).toThrow(
      "No request in progress",
    );
  });
});
